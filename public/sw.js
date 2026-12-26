// Only cache public Academy documents and packaged assets.
const VERSION = 'lha-v10-public-cache';
const STATIC = VERSION + '-static', MEDIA = VERSION + '-media', PAGES = VERSION + '-pages';
// Vercel cleanUrls redirects .html. Never follow redirects while installing.
const CORE = ['/', '/offline', '/offline-fallback', '/assets/offline-return.js', '/favicon.svg', '/site.webmanifest',
  '/brand/lha-mark-black.png', '/brand/lha-mark-white.png', '/brand/lha-wordmark-black.svg',
  '/brand/lha-wordmark-white.svg'];
const PRIVATE=/\/api(?:\/|\?|$)|\/auth\b|\/account\b|\/checkout\b|\/order-tracking\b|\/(?:orders|cart|favorites|compare)\b/i;
const PUBLIC_PAGE = /^\/(?:$|(?:about|faq|help|size-guide|offline|cookies|terms|privacy-policy|refund-policy|shipping-returns)\/?$|(?:products|shop|programs|events|online-training|coaches)(?:\/[\w-]+){0,2}\/?$)/i;

let publicEpoch = 0;
let staticWrites = 0;
// Leave room for the current bundle and the retained client generations.
const MAX_STATIC_ASSETS = 480;

function cacheable(response, path) {
  // SPA rewrites can return HTML with status 200 for a missing lazy chunk.
  // Neither these responses nor JSON errors may become permanent asset hits.
  const documentAsAsset = /\.(?:js|css|png|jpe?g|webp|avif|svg|woff2?)$/i.test(path) &&
    /^(?:text\/html|application\/(?:xhtml\+xml|(?:problem\+)?json))\b/i.test(response.headers.get('content-type') || '');
  return !documentAsAsset && response.status === 200 && !response.redirected &&
    !/\b(?:no-store|private|no-cache)\b/i.test(response.headers.get('cache-control') || '') &&
    !response.headers.get('vary')?.split(',').some(value => ['*','authorization','cookie'].includes(value.trim().toLowerCase()));
}

async function trimStatic(cache) {
  const assets = (await cache.keys()).filter(key => !CORE.includes(new URL(key.url).pathname));
  const excess = assets.length - MAX_STATIC_ASSETS;
  if (excess > 0) await Promise.all(assets.slice(0, excess).map(key => cache.delete(key)));
}

async function store(name, request, response, maximum, epoch) {
  if (epoch !== publicEpoch || response.status >= 500) return;
  try {
    const cache = await caches.open(name);
    if (epoch !== publicEpoch) return;
    if (!cacheable(response, new URL(request.url).pathname)) {
      // A withdrawn page or a newly private response supersedes the old copy.
      if (response.ok || response.redirected || [401,403,404,410].includes(response.status))
        await cache.delete(request);
      return;
    }
    await cache.put(request,response);
    // Amortize key enumeration across a burst of new, hashed chunks.
    if (name === STATIC && ++staticWrites % 32 === 0) await trimStatic(cache);
    if (maximum) {
      const keys = await cache.keys();
      await Promise.all(keys.slice(0,Math.max(0,keys.length-maximum)).map(key=>cache.delete(key)));
    }
  } catch { /* Storage limits must not prevent an online response. */ }
}

async function match(name, request) {
  try {
    const cache = await caches.open(name);
    const hit = await cache.match(request);
    // Older workers populated the install cache without checking response policy.
    if (!hit) return undefined;
    if (cacheable(hit, new URL(request.url ?? request, location.origin).pathname)) return hit;
    await cache.delete(request);
  }
  catch { return undefined; }
}

async function offlineDocument() {
  const shell = await match(STATIC, '/offline-fallback');
  if (!shell) return Response.error();
  // The installation response belongs to /offline-fallback. Its URL, validators
  // and public cache lifetime must not follow a visitor to /faq or /shop.
  // The body in CacheStorage is already decoded. Retain CSP and other policies.
  const headers = new Headers(shell.headers);
  for (const field of ['content-encoding', 'content-length', 'etag', 'last-modified', 'expires', 'age'])
    headers.delete(field);
  headers.set('Cache-Control', 'no-store');
  return new Response(await shell.arrayBuffer(), { headers });
}

// A fetch resolves on headers. A broken HTML stream must still be able to
// reach the bounded second attempt before the browser commits the document.
// Give WebKit a completed, navigation-local response, independent of the old
// network load. Normal first visits retain their streaming response.
async function recoveredPage(response) {
  if (response.status !== 200 || !/^text\/html\b/i.test(response.headers.get('content-type') || ''))
    return response;
  const headers = new Headers(response.headers);
  for (const name of ['content-length', 'content-encoding', 'etag']) headers.delete(name);
  return new Response(await response.arrayBuffer(), { headers, statusText: response.statusText });
}

// WebKit can keep a failed navigation alive across a same-URL retry. Remember
// only the public path in memory, never a visitor's query or a private URL.
let lastFallback;
async function fetchPage(request, url, fresh, timeout) {
  const controller = new AbortController();
  let timer;
  try {
    const deadline = new Promise((_, reject) => {
      timer = setTimeout(() => {
        reject(new Error('Navigation timed out'));
        controller.abort();
      }, timeout);
    });
    // A new public GET is independent of the abandoned navigation and its
    // signal. Keep the exact requested URL, with no redirect or credentials.
    const network = fresh
      ? fetch(url.href, { signal: controller.signal, credentials: 'omit', mode: 'same-origin',
        redirect: 'error', cache: 'no-store', headers: { Accept: 'text/html' } })
      : fetch(request, { signal: controller.signal, ...(url.search ? {cache:'no-store'} : {}) });
    const response = await Promise.race([fresh ? network.then(recoveredPage) : network, deadline]);
    if (response.type === 'error') throw new Error('Network response unavailable');
    return response;
  } finally { clearTimeout(timer); }
}

async function installPublicCore() {
  const cache = await caches.open(STATIC);
  const assets = await Promise.all(CORE.map(async path => {
    const response = await fetch(path, { credentials: 'omit', cache: 'no-store', redirect: 'error' });
    if (!response.ok) throw new Error('Offline asset unavailable');
    return { path, response };
  }));
  // Keep the previous worker if the fallback cannot be safely served offline.
  const fallback = assets.find(asset => asset.path === '/offline-fallback');
  if (!cacheable(fallback.response, fallback.path)) throw new Error('Offline fallback is not public');
  // Only the optional, locally installed retry handler belongs in the
  // standalone fallback. A rewritten SPA document must still fail install.
  const body = await fallback.response.clone().text();
  const retry = '<script defer src="/assets/offline-return.js"></script>';
  const handler = assets.find(asset => asset.path === '/assets/offline-return.js');
  if (!/^text\/html\b/i.test(fallback.response.headers.get('content-type') || '') ||
      /<script\b/i.test(body.replace(retry, '')) ||
      (body.includes(retry) && !cacheable(handler.response, handler.path)))
    throw new Error('Invalid offline fallback');
  await Promise.all(assets.filter(asset => asset !== fallback && cacheable(asset.response, asset.path))
    .map(({ path, response }) => cache.put(path, response)));
  // Preserve the last working fallback if any other write failed (e.g. quota).
  await cache.put(fallback.path, fallback.response);
}

self.addEventListener('install', event => event.waitUntil(installPublicCore()));
self.addEventListener('activate', event => event.waitUntil((async()=>{
  try {
    for (const name of await caches.keys()) {
      if (/^lha-v\d+[-\w]*-(?:static|media|pages)$/.test(name) && ![STATIC,MEDIA,PAGES].includes(name))
        await caches.delete(name);
    }
    await trimStatic(await caches.open(STATIC));
  } catch { /* Cleanup failures must not prevent activation. */ }
  await self.clients.claim();
})()));

self.addEventListener('fetch', event => {
  const r = event.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin || r.cache === 'no-store') return;
  if (PRIVATE.test(u.href) || r.headers.has('authorization') || (r.mode === 'navigate' && !PUBLIC_PAGE.test(u.pathname))) {
    // Bypass the browser's HTTP cache as well as the worker's CacheStorage.
    event.respondWith((async () => {
      const response = await fetch(r, { cache: 'no-store' });
      // A navigation can also reach WebKit's page cache. Enforce the policy
      // on the document itself if the origin omitted it.
      if (r.mode !== 'navigate' || !response.ok || response.redirected ||
          /\bno-store\b/i.test(response.headers.get('cache-control') || '')) return response;
      const policy = new Headers(response.headers);
      policy.set('Cache-Control', 'private, no-store');
      return new Response(response.body, {status: response.status, statusText: response.statusText, headers: policy});
    })());
    return;
  }
  if (r.headers.has('range')) return;
  const epoch = publicEpoch;
  if (r.mode === 'navigate' && PUBLIC_PAGE.test(u.pathname)) {
    event.respondWith((async()=>{
      const reconnect = lastFallback?.path === u.pathname && lastFallback.expires > Date.now();
      try {
        let response;
        try {
          response = await fetchPage(r, u, reconnect, reconnect ? 2000 : 4500);
        } catch (error) {
          if (!reconnect) throw error;
          response = await fetchPage(r, u, true, 2500);
        }
        if (reconnect) lastFallback = undefined;
        if (!u.search) event.waitUntil(store(PAGES,r,response.clone(),24,epoch));
        return response;
      } catch {
        const cached = !u.search && await match(PAGES,r);
        if (cached) return cached;
        lastFallback = {path: u.pathname, expires: Date.now() + 120000};
        return offlineDocument();
      }
    })());
    return;
  }
  if (r.mode === 'navigate' || u.search) return;
  const media = /^\/(?:media|images|brand|assets)\/.*\.(?:png|jpg|jpeg|webp|avif|svg|woff2?)$/i.test(u.pathname);
  if (!media && !/^\/assets\/[^/]+\.(?:js|css)$/i.test(u.pathname)) return;
  // The disconnected fallback must be able to render its pre-installed mark
  // even on a new device with an empty media cache.
  const name = media && !CORE.includes(u.pathname) ? MEDIA : STATIC;
  event.respondWith((async()=>{
    const hit = await match(name,r);
    if (hit && !media) return hit;
    const refresh = fetch(r);
    // Clone before returning the stream. Persisting it must not delay a lazy
    // script or stylesheet, even when storage or cleanup is slow.
    event.waitUntil(refresh.then(
      response => store(name,r,response.clone(),name === MEDIA ? 160 : 0,epoch),
      () => {},
    ));
    return hit || await refresh;
  })());
});
self.addEventListener('message', event => {
  if (event.data?.type === 'SKIP_WAITING') event.waitUntil(self.skipWaiting());
  if (event.data?.type === 'CLEAR_SAFE_CACHES') {
    lastFallback = undefined;
    publicEpoch++;
    event.waitUntil(Promise.all([caches.delete(MEDIA),caches.delete(PAGES)]));
  }
});

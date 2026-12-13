// Only cache public Academy documents and packaged assets.
const VERSION = 'lha-v10-public-cache';
const STATIC = VERSION + '-static', MEDIA = VERSION + '-media', PAGES = VERSION + '-pages';
const CORE = ['/', '/offline', '/offline-fallback.html', '/favicon.svg', '/site.webmanifest',
  '/brand/lha-mark-black.png', '/brand/lha-mark-white.png', '/brand/lha-wordmark-black.svg',
  '/brand/lha-wordmark-white.svg'];
const PRIVATE=/\/api(?:\/|\?|$)|\/auth\b|\/account\b|\/checkout\b|\/order-tracking\b|\/(?:orders|cart|favorites|compare)\b/i;
const PUBLIC_PAGE = /^\/(?:$|(?:about|faq|help|size-guide|offline|cookies|terms|privacy-policy|refund-policy|shipping-returns)\/?$|(?:products|shop|programs|events|online-training|coaches)(?:\/[\w-]+){0,2}\/?$)/i;

function cacheable(response) {
  return response.status === 200 && !response.redirected &&
    !/\b(?:no-store|private|no-cache)\b/i.test(response.headers.get('cache-control') || '') &&
    !response.headers.get('vary')?.split(',').some(value => ['*','authorization','cookie'].includes(value.trim().toLowerCase()));
}

async function store(name, request, response, maximum) {
  if (!cacheable(response)) return;
  try {
    const cache = await caches.open(name);
    await cache.put(request,response);
    if (maximum) {
      const keys = await cache.keys();
      await Promise.all(keys.slice(0,Math.max(0,keys.length-maximum)).map(key=>cache.delete(key)));
    }
  } catch { /* Storage limits must not prevent an online response. */ }
}

async function match(name, request) {
  try {
    const hit = await (await caches.open(name)).match(request);
    // Older workers populated the install cache without checking response policy.
    return hit && cacheable(hit) ? hit : undefined;
  }
  catch { return undefined; }
}

async function installPublicCore() {
  const cache = await caches.open(STATIC);
  const assets = await Promise.all(CORE.map(async path => {
    const response = await fetch(path, { credentials: 'omit', cache: 'no-store', redirect: 'error' });
    if (!response.ok) throw new Error('Offline asset unavailable');
    return { path, response };
  }));
  // Keep the previous worker if the fallback cannot be safely served offline.
  const fallback = assets.find(asset => asset.path === '/offline-fallback.html');
  if (!cacheable(fallback.response)) throw new Error('Offline fallback is not public');
  await Promise.all(assets.filter(asset => cacheable(asset.response))
    .map(({ path, response }) => cache.put(path, response)));
}

self.addEventListener('install', event => event.waitUntil(installPublicCore()));
self.addEventListener('activate', event => event.waitUntil((async()=>{
  for (const name of await caches.keys()) {
    if (/^lha-v\d+[-\w]*-(?:static|media|pages)$/.test(name) && ![STATIC,MEDIA,PAGES].includes(name))
      await caches.delete(name);
  }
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
  if (r.mode === 'navigate' && PUBLIC_PAGE.test(u.pathname)) {
    event.respondWith((async()=>{
      const ctrl = new AbortController();
      const timer = setTimeout(()=>ctrl.abort(),4500);
      try {
        const response = await fetch(r,{signal:ctrl.signal, ...(u.search ? {cache:'no-store'} : {})});
        if (!u.search) event.waitUntil(store(PAGES,r,response.clone(),24));
        return response;
      } catch {
        return (!u.search && await match(PAGES,r)) || await match(STATIC,'/offline-fallback.html') || Response.error();
      } finally { clearTimeout(timer); }
    })());
    return;
  }
  if (r.mode === 'navigate' || u.search) return;
  const media = /^\/(?:media|images|brand|assets)\/.*\.(?:png|jpg|jpeg|webp|avif|svg|woff2?)$/i.test(u.pathname);
  if (!media && !/^\/assets\/[^/]+\.(?:js|css)$/i.test(u.pathname)) return;
  const name = media ? MEDIA : STATIC;
  event.respondWith((async()=>{
    const hit = await match(name,r);
    if (hit && !media) return hit;
    const refresh = fetch(r).then(async response=>{
      await store(name,r,response.clone(),media ? 160 : 0);
      return response;
    });
    event.waitUntil(refresh.then(()=>{},()=>{}));
    return hit || await refresh;
  })());
});
self.addEventListener('message', event => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
  if (event.data?.type === 'CLEAR_SAFE_CACHES') event.waitUntil(Promise.all([caches.delete(MEDIA),caches.delete(PAGES)]));
});

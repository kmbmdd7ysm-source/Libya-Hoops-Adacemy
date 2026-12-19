import { createHash } from 'node:crypto';
import { transformSync } from 'esbuild';

// This listener must survive a failed download of every optional starter.
// Only a browser-reported load error for the generated module can trigger a
// retry. Never replace a rendered view or replay a form, token or API operation.
function watchEntry() {
  const misses = new Set();
  let recovering = false;
  const stop = () => removeEventListener('error', failed, true);
  function failed(event) {
    const script = event.target;
    if (!event.isTrusted) return;
    if (script instanceof HTMLLinkElement && script.rel === 'modulepreload') {
      const href = script.getAttribute('href');
      if (
        /^\/assets\/(?:react|helmet)-[\w-]{8}\.js$/.test(href) &&
        script.href === location.origin + href
      )
        misses.add(script.href);
      return;
    }
    if (
      recovering ||
      !(script instanceof HTMLScriptElement) ||
      script !== document.querySelector('script[type="module"][src]') ||
      !/^\/assets\/index-[\w-]{8}\.js$/.test(script.getAttribute('src')) ||
      script.src !== location.origin + script.getAttribute('src')
    )
      return;
    recovering = true;
    // Lazy chunks import the canonical entry themselves. A cache-busting
    // module URL would produce two sets of providers and two React roots.
    const original = location.href;
    // An input in this document blocks replacement. Browser userActivation
    // can be inherited from a prior navigation or accessibility tooling.
    const interaction = new AbortController();
    const cancel = () => interaction.abort();
    for (const type of ['keydown', 'pointerdown', 'input', 'pagehide'])
      addEventListener(type, cancel, { capture: true, signal: interaction.signal });
    function retry() {
      const root = document.getElementById('root');
      if (
        !root ||
        root.hasChildNodes() ||
        location.href !== original ||
        location.search ||
        location.hash ||
        document.forms.length ||
        interaction.signal.aborted
      )
        return cancel();
      if (!navigator.onLine) {
        addEventListener('online', retry, { once: true, signal: interaction.signal });
        return;
      }
      try {
        // Only one recovery per tab until a bundle successfully runs. Avoid
        // retries entirely when storage is denied or silently drops writes.
        const marker = 'lha-entry-recovery';
        if (sessionStorage.getItem(marker)) return cancel();
        // WebKit can keep failed modulepreloads across a same-URL navigation.
        // Revalidate only failed build dependencies before the single GET.
        if (misses.size) {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 2500);
          const refresh = [...misses]
            .slice(0, 2)
            .map((url) =>
              fetch(url, { cache: 'reload', redirect: 'error', signal: controller.signal }),
            );
          misses.clear();
          Promise.allSettled(refresh).then(() => {
            clearTimeout(timer);
            retry();
          });
          return;
        }
        cancel();
        sessionStorage.setItem(marker, '1');
        if (sessionStorage.getItem(marker) === '1') location.replace(original);
      } catch {
        cancel();
        // Respect restricted storage and navigation settings.
      }
    }
    const start = () => setTimeout(retry, 350);
    if (document.readyState === 'loading')
      addEventListener('DOMContentLoaded', start, { once: true });
    else start();
  }
  addEventListener('error', failed, true);
  addEventListener('load', stop, { once: true });
}

const code = transformSync('(' + watchEntry.toString() + ')()', {
  minify: true,
  target: 'es2020',
}).code.trim();
export const rescueHash = "'sha256-" + createHash('sha256').update(code).digest('base64') + "'";

export function protectEntry(page, deployment) {
  const policy = deployment.headers
    .find((rule) => rule.source === '/(.*)')
    ?.headers.find((header) => header.key === 'Content-Security-Policy')?.value;
  const sources = policy
    ?.split(';')
    .find((directive) => directive.trim().startsWith('script-src '));
  if (!sources?.trim().split(/\s+/).includes(rescueHash))
    throw new Error('Missing entry rescue CSP pin in vercel.json: ' + rescueHash);
  const entry = /<script type="module" crossorigin src="\/assets\/index-[\w-]{8}\.js">/g;
  if (page.match(entry)?.length !== 1) throw new Error('Expected exactly one local app module');
  return page.replace(entry, (tag) => '<script>' + code + '</script>' + tag);
}

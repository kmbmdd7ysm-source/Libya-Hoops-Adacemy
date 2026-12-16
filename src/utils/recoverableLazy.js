import { createElement, lazy, useEffect, useState } from 'react';

// Only recover loading failures. Never re-run a module that threw during
// evaluation or translate a component error into an offline result.
function unavailable(error) {
  return /failed to fetch dynamically imported module|error loading dynamically imported module|importing a module script failed|unable to preload css|loading chunk .* failed/i.test(
    error?.message,
  );
}

// WebKit and Firefox can retain a rejected module key for the lifetime of the
// document. Only accept a single literal import of a hashed sibling in our own
// emitted loader. Never take a path from an error, the DOM or the current URL.
export function retryAsset(source) {
  const literals = [...source.matchAll(/\bimport\(\s*(['"])(\.\/[\w-]+-[\w-]{8}\.js)\1\s*\)/g)];
  if (literals.length !== 1 || source.match(/\bimport\s*\(/g)?.length !== 1) return null;
  return literals[0][2];
}

// Vite remembers a CSS dependency even after the link failed. Calling
// load() again by itself then renders an unstyled page. Reuse the exact
// local link in its original cascade position, once per recovery trigger.
function captureSheet(error, styles) {
  const match = /^Unable to preload CSS for (\/assets\/[\w-]+-[\w-]{8}\.css)$/.exec(error.message);
  if (!match) return;
  const link = /** @type {HTMLLinkElement | null} */ (
    document.querySelector(`link[rel="stylesheet"][href="${match[1]}"]`)
  );
  if (!link || link.href !== location.origin + match[1]) return;
  const original = link.href;
  let count = 0;
  /** @type {Promise<void> | undefined} */
  let pending;
  styles.retry = () => {
    if (pending) return pending;
    pending = new Promise((resolve, reject) => {
      const finish = (event) => {
        clearTimeout(timeout);
        link.removeEventListener('load', finish);
        link.removeEventListener('error', finish);
        pending = undefined;
        if (event?.type !== 'load') return reject(error);
        delete styles.retry;
        resolve();
      };
      const timeout = window.setTimeout(finish, 15000);
      link.addEventListener('load', finish);
      link.addEventListener('error', finish);
      link.href = original + '?lha_css_retry=' + ++count;
    });
    return pending;
  };
}

// Keep the normal React.lazy/Suspense path. If a download failed, React would
// otherwise retain that rejection for the lifetime of the tab. Recover only
// the requested module, without reloading the document, providers or forms.
export function recoverableLazy(load, Fallback = null, styles = {}) {
  let recovered;
  let attempt = 0;
  function Recovery(props) {
    const [component, setComponent] = useState(() => recovered);
    const [failure, setFailure] = useState(null);
    useEffect(() => {
      if (component) return;
      let mounted = true;
      let pending = false;
      async function retry() {
        if (pending || !navigator.onLine) return;
        pending = true;
        try {
          if (styles.retry) await styles.retry();
          // An earlier modulepreload can fail at the same time as the CSS.
          // Always refresh the module key after restoring its styles.
          const retryPath =
            new URL(import.meta.url).origin === window.location.origin
              ? retryAsset(Function.prototype.toString.call(load))
              : null;
          const module = retryPath
            ? await import(/* @vite-ignore */ `${retryPath}?lha_retry=${++attempt}`)
            : await load();
          recovered = module.default;
          if (mounted) setComponent(() => recovered);
        } catch (error) {
          if (mounted && !unavailable(error)) setFailure(error);
        } finally {
          pending = false;
        }
      }
      // A single delayed attempt for transient failures, then only reconnect
      // or an explicit revisit. Cancelling the view cancels pending retries.
      const timer = navigator.onLine ? window.setTimeout(retry, 500) : undefined;
      const reconnect = () => {
        clearTimeout(timer);
        void retry();
      };
      window.addEventListener('online', reconnect);
      return () => {
        mounted = false;
        clearTimeout(timer);
        window.removeEventListener('online', reconnect);
      };
    }, [component]);
    if (failure) throw failure;
    if (component) return createElement(component, props);
    return Fallback ? createElement(Fallback) : null;
  }

  return lazy(async () => {
    if (styles.retry) return { default: Recovery };
    try {
      return await load();
    } catch (error) {
      if (!unavailable(error)) throw error;
      captureSheet(error, styles);
      return { default: Recovery };
    }
  });
}

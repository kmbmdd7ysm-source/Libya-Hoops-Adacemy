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

// Keep the normal React.lazy/Suspense path. If a download failed, React would
// otherwise retain that rejection for the lifetime of the tab. Recover only
// the requested module, without reloading the document, providers or forms.
export function recoverableLazy(load, Fallback = null) {
  let recovered;
  let retryPath;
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
    try {
      return await load();
    } catch (error) {
      if (!unavailable(error)) throw error;
      if (
        !/unable to preload css/i.test(error.message) &&
        new URL(import.meta.url).origin === window.location.origin
      ) {
        retryPath = retryAsset(Function.prototype.toString.call(load));
      }
      return { default: Recovery };
    }
  });
}

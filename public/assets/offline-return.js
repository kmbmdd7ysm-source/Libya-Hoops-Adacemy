// WebKit can abort a second navigation to a URL that just failed. Recover
// the existing public document in place. The ordinary link still works
// without JS. No automatic reload, HTML injection or submission replay.
(() => {
  const retry = document.querySelector('nav a[href=""]');
  if (
    !retry ||
    !/^\/(?:about|faq|help|size-guide|offline|cookies|terms|privacy-policy|refund-policy|shipping-returns|(?:products|shop|programs|events|online-training|coaches)(?:\/[\w-]+){0,2})\/?$/i.test(
      location.pathname,
    )
  )
    return;
  let pending = false;
  retry.addEventListener('click', async (event) => {
    if (event.button || event.altKey || event.metaKey || event.shiftKey || event.ctrlKey) return;
    event.preventDefault();
    if (pending) return;
    pending = true;
    const url = location.href;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    let sheet, root;
    try {
      const read = () =>
        fetch(url, {
          signal: controller.signal,
          cache: 'no-store',
          credentials: 'omit',
          redirect: 'error',
          mode: 'same-origin',
          referrerPolicy: 'no-referrer',
          headers: { Accept: 'text/html' },
        });
      // WebKit can reject the first fetch before headers after an interrupted
      // navigation. Allow one fresh public GET within the original deadline.
      // An HTTP response, aborted signal or changed route must end the attempt.
      let response;
      try {
        response = await read();
      } catch (error) {
        if (error?.name !== 'TypeError' || controller.signal.aborted || location.href !== url)
          return;
        await new Promise((resolve) => setTimeout(resolve, 150));
        if (controller.signal.aborted || location.href !== url) return;
        response = await read();
      }
      if (
        response.status !== 200 ||
        !/^text\/html\b/i.test(response.headers.get('content-type') || '')
      )
        return;
      const html = await response.text();
      // Only the two hashed entry assets emitted by Vite can be loaded.
      const script = html.match(
        /<script type="module" crossorigin src="(\/assets\/index-[\w-]{8}\.js)">/,
      );
      const css = html.match(
        /<link rel="stylesheet" crossorigin href="(\/assets\/index-[\w-]{8}\.css)">/,
      );
      if (!script || !css || location.href !== url) return;
      sheet = document.createElement('link');
      sheet.rel = 'stylesheet';
      sheet.href = css[1];
      sheet.media = 'print';
      await new Promise((resolve, reject) => {
        sheet.onload = resolve;
        sheet.onerror = reject;
        controller.signal.addEventListener('abort', reject, { once: true });
        document.head.append(sheet);
      });
      if (controller.signal.aborted || location.href !== url) return;
      root = document.createElement('div');
      root.id = 'root';
      root.hidden = true;
      document.body.append(root);
      await import(script[1]);
      document.querySelector('main')?.remove();
      document.head.querySelector('style')?.remove();
      document.head.querySelector('meta[name="robots"]')?.remove();
      sheet.media = 'all';
      root.hidden = false;
      root = sheet = null;
    } catch {
      // A failed attempt leaves the same offline document and controls intact.
    } finally {
      clearTimeout(timer);
      sheet?.remove();
      root?.remove();
      pending = false;
    }
  });
})();

// This small deferred script may finish before React on a slow connection.
// Activate the ordinary stylesheet even when the page isn't the public home.
(() => {
  const sheet = document.getElementById('home-sheet');
  const template = document.getElementById('home-first-visit');
  const root = document.getElementById('root');
  if (!sheet || !template || !root) return;
  // A still-loading blocking sheet can stall WebKit's animation frames.
  // Keep the exact first-view rules active until the full sheet arrives.
  function complete() {
    sheet.media = 'all';
    document.getElementById('home-first')?.remove();
  }
  // A failed fetch can leave an empty or unreadable CSSStyleSheet.
  sheet.addEventListener('load', complete, { once: true });
  try {
    if (sheet.sheet?.cssRules.length) complete();
  } catch {
    // Keep the first view intact until a successful stylesheet load.
  }
  try {
    if (
      location.pathname !== '/' ||
      location.search ||
      location.hash ||
      root.hasChildNodes() ||
      localStorage.length ||
      !navigator.onLine ||
      matchMedia('(display-mode: standalone)').matches ||
      navigator.standalone
    )
      return;
    root.setAttribute('data-home-start', '');
    root.append(template.content);
    root.querySelector('.hero-poster').src = '/media/hero/lha-hero-poster.webp';
    // Links work natively. Hold a pending button or currency selection until
    // the original element is interactive. Never replay into a different page.
    const pending = new Map();
    function remember(e) {
      if (!root.hasAttribute('data-home-start')) return;
      const control = e.target.closest(e.type === 'change' ? 'select' : 'button');
      if (!control) return;
      // The anonymous template is always English. Persist this explicit
      // choice before a native link can unload the page. Hydration consumes
      // the choice without replaying a toggle or writing an older preference.
      if (control.matches('.lang-text-btn, .menu-language')) {
        if (!root.hasAttribute('data-home-language')) {
          root.setAttribute('data-home-language', 'ar');
          try {
            localStorage.setItem('lha-language', 'ar');
          } catch {
            // Storage may be refused. Keep the choice for this document.
          }
        }
        return;
      }
      const key = control.closest('.cookie-banner') ? 'consent' : control;
      pending.set(key, { control, value: control.value });
    }
    root.addEventListener('click', remember, true);
    root.addEventListener('change', remember, true);
    const observer = new MutationObserver(() => {
      if (!root.querySelector('.site-header[data-hydrated="true"]')) return;
      observer.disconnect();
      root.removeEventListener('click', remember, true);
      root.removeEventListener('change', remember, true);
      if (location.pathname !== '/') return;
      for (const { control, value } of pending.values()) {
        if (!root.contains(control)) continue;
        if (control.tagName === 'BUTTON') control.click();
        else {
          control.value = value;
          control.dispatchEvent(new Event('change', { bubbles: true }));
        }
      }
    });
    observer.observe(root, { subtree: true, attributes: true, attributeFilter: ['data-hydrated'] });
  } catch {
    root.removeAttribute('data-home-start');
  } finally {
    template.remove();
    if (!root.hasAttribute('data-home-start')) sheet.media = 'all';
  }
})();

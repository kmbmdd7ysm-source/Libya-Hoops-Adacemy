import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { useLanguage } from '../../context/LanguageContext';

export default function RouteExperience({ children }) {
  const { pathname } = useLocation();
  const { lang } = useLanguage();
  const shellRef = useRef(null);
  const liveRef = useRef(null);
  const previousPath = useRef(pathname);

  useEffect(() => {
    const shell = shellRef.current;
    const live = liveRef.current;
    const navigated = previousPath.current !== pathname;
    previousPath.current = pathname;
    const originalFocus = document.activeElement;
    live.textContent = '';
    const frame = navigated
      ? requestAnimationFrame(() => shell.classList.add('route-enter'))
      : null;

    // Lazy pages initially contain only the loading screen. Announce the new
    // heading once it exists in this route's shell, including on language changes.
    function announce() {
      const heading = shell.querySelector('h1');
      if (!heading) return false;
      live.textContent = heading.innerText.trim().replace(/\s+/g, ' ');
      if (
        navigated &&
        !heading.matches(
          '[contenteditable], [role]:not([role="heading"]), [tabindex]:not([tabindex="-1"])',
        ) &&
        document.activeElement === originalFocus &&
        !shell.contains(originalFocus) &&
        !document.querySelector('[role="dialog"][aria-modal="true"]:not([hidden])')
      ) {
        heading.tabIndex = -1;
        heading.focus({ preventScroll: true });
      }
      return true;
    }
    let observer;
    if (!announce()) {
      observer = new MutationObserver(() => {
        if (announce()) observer.disconnect();
      });
      observer.observe(shell, { childList: true, subtree: true });
    }
    return () => {
      observer?.disconnect();
      if (frame !== null) cancelAnimationFrame(frame);
    };
  }, [pathname, lang]);

  return (
    <>
      <div
        ref={liveRef}
        id="route-announcer"
        className="sr-only"
        aria-live="polite"
        aria-atomic="true"
      />
      <div ref={shellRef} key={pathname} className="route-shell">
        {children}
      </div>
    </>
  );
}

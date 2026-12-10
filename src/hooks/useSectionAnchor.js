import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';

// A shared link can arrive before its lazy-loaded document has rendered.
export function useSectionAnchor(prefix) {
  const { pathname, hash } = useLocation();
  useEffect(() => {
    if (!hash.startsWith('#' + prefix)) return;
    const section = document.getElementById(hash.slice(1));
    if (!section) return;
    section.focus({ preventScroll: true });
    section.scrollIntoView({ block: 'start', behavior: 'instant' });
  }, [pathname, hash, prefix]);
}

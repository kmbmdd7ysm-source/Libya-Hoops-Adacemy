import { useLayoutEffect, useRef } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';

export default function ScrollToTop() {
  const { pathname, hash, key } = useLocation();
  const navigation = useNavigationType();
  const positions = useRef(new Map());
  const previousPath = useRef(null);
  useLayoutEffect(() => {
    const original = history.scrollRestoration;
    history.scrollRestoration = 'manual';
    return () => {
      history.scrollRestoration = original;
    };
  }, []);
  useLayoutEffect(() => {
    const entries = positions.current;
    // The prerendered home can already be scrolled when React arrives.
    // Preserve that first position without changing later route restoration.
    const initialHome = previousPath.current === null && pathname === '/' && navigation === 'POP';
    const changed = pathname !== previousPath.current;
    previousPath.current = pathname;
    const saved = navigation === 'POP' ? entries.get(key) : null;
    let observer;
    let timer;
    let frame;
    let restoring = false;
    const stop = () => {
      restoring = false;
      observer?.disconnect();
      clearTimeout(timer);
      cancelAnimationFrame(frame);
    };
    const save = () => {
      if (!restoring) entries.set(key, { y: window.scrollY });
    };
    function recordClick(event) {
      const link = event.target.closest?.('[data-catalog-link]');
      const card = link?.closest('[data-catalog-entry]');
      if (!card) return;
      stop();
      entries.set(key, {
        y: window.scrollY,
        card: card.dataset.catalogEntry,
        link: link.dataset.catalogLink,
        offset: link.getBoundingClientRect().top,
      });
    }

    if (changed && !hash && !initialHome) {
      window.scrollTo({ top: saved?.y || 0, behavior: 'instant' });
      if (saved?.y || saved?.card) {
        restoring = true;
        const align = () => {
          const selector =
            saved.card &&
            `[data-catalog-entry="${CSS.escape(saved.card)}"] [data-catalog-link="${CSS.escape(saved.link)}"]`;
          const link = selector && document.querySelector(selector);
          const target = link
            ? window.scrollY + link.getBoundingClientRect().top - saved.offset
            : saved.y;
          if (Math.abs(window.scrollY - target) >= 1)
            window.scrollTo({ top: target, behavior: 'instant' });
        };
        if (typeof ResizeObserver !== 'undefined') {
          observer = new ResizeObserver(align);
          observer.observe(document.body);
          const main = document.querySelector('main');
          if (main) observer.observe(main);
        }
        frame = requestAnimationFrame(align);
        document.fonts?.ready.then(() => {
          if (restoring) align();
        });
        timer = setTimeout(() => {
          align();
          stop();
        }, 1200);
      }
    }
    save();
    const onScroll = () => {
      if (!entries.get(key)?.card) save();
    };
    const onInteraction = () => {
      stop();
      save();
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    document.addEventListener('click', recordClick, true);
    const userEvents = ['wheel', 'pointerdown', 'keydown', 'touchstart'];
    userEvents.forEach((name) =>
      window.addEventListener(name, onInteraction, { passive: true, capture: true }),
    );
    if (entries.size > 200) entries.delete(entries.keys().next().value);
    return () => {
      stop();
      window.removeEventListener('scroll', onScroll);
      document.removeEventListener('click', recordClick, true);
      userEvents.forEach((name) => window.removeEventListener(name, onInteraction, true));
    };
  }, [pathname, hash, key, navigation]);
  return null;
}

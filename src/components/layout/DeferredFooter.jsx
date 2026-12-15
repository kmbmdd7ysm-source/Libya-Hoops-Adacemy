import { recoverableLazy as lazy } from '../../utils/recoverableLazy';
import { Suspense, useEffect, useRef, useState } from 'react';

const Footer = lazy(() => import('./Footer'));

export default function DeferredFooter() {
  const anchorRef = useRef(null);
  const hasNewsletterAction = () =>
    new URLSearchParams(globalThis.location?.hash.slice(1)).has('newsletter_action');
  const [ready, setReady] = useState(hasNewsletterAction);
  useEffect(() => {
    if (ready) return;
    const onLink = () => {
      if (hasNewsletterAction()) setReady(true);
    };
    window.addEventListener('hashchange', onLink);
    return () => window.removeEventListener('hashchange', onLink);
  }, [ready]);

  useEffect(() => {
    const anchor = anchorRef.current;
    if (!anchor || ready) return undefined;
    if (!('IntersectionObserver' in globalThis)) {
      setReady(true);
      return undefined;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        setReady(true);
        observer.disconnect();
      },
      { rootMargin: '640px 0px', threshold: 0 },
    );
    observer.observe(anchor);
    return () => observer.disconnect();
  }, [ready]);

  return (
    <div ref={anchorRef} className={`deferred-footer${ready ? ' is-ready' : ''}`}>
      {ready && (
        <Suspense fallback={null}>
          <Footer />
        </Suspense>
      )}
    </div>
  );
}

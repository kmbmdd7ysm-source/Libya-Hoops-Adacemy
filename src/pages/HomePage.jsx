import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useLanguage } from '../context/LanguageContext';
import { SITE } from '../config';
import Seo, { organizationSchema } from '../components/common/Seo';
import CinematicHero from '../components/experience/CinematicHero';

const HomeDeferredContent = lazy(() => import('./HomeDeferredContent'));

function DeferredHomeContent() {
  const anchorRef = useRef(null);
  const [ready, setReady] = useState(false);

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
      { rootMargin: '280px 0px', threshold: 0 },
    );
    observer.observe(anchor);
    return () => observer.disconnect();
  }, [ready]);

  return (
    <div ref={anchorRef} className={`home-deferred-anchor${ready ? ' is-ready' : ''}`}>
      {ready && (
        <Suspense fallback={null}>
          <HomeDeferredContent />
        </Suspense>
      )}
    </div>
  );
}

export default function HomePage() {
  const { pick, t } = useLanguage();

  return (
    <>
      <Seo
        title={`${SITE.name} — ${pick(SITE.slogan)}`}
        description={t.home.heroText}
        path="/"
        jsonLd={organizationSchema()}
      />
      <CinematicHero />

      <DeferredHomeContent />
    </>
  );
}

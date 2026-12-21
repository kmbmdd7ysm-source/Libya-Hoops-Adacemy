import { recoverableLazy as lazy } from '../utils/recoverableLazy';
import { Suspense, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLanguage } from '../context/LanguageContext';
import { SITE } from '../config';
import Icon from '../components/icons/Icon';
import Seo, { organizationSchema } from '../components/common/Seo';
import CinematicHero from '../components/experience/CinematicHero';

const HomeDeferredContent = lazy(() => import('./HomeDeferredContent'));

const pathways = [
  {
    id: 'digital',
    href: '/online-training#training-goals',
    image: '/images/training/full-body-strength.webp',
    sources:
      '/images/training/full-body-strength.opt.webp 960w, /images/training/full-body-strength.webp 1408w',
    width: 1408,
    height: 768,
    title: { en: 'Train by goal', ar: 'اختر هدفك التدريبي' },
  },
  {
    id: 'culture',
    href: '/shop',
    image: '/images/categories/courtside-bench.webp',
    sources:
      '/images/categories/courtside-bench-mobile.webp 1000w, /images/categories/courtside-bench.webp 1600w',
    width: 1600,
    height: 900,
    title: { en: 'Shop all gear', ar: 'كل المنتجات' },
  },
];

const collections = [
  {
    id: 'clothing',
    title: { en: 'Apparel', ar: 'الملابس' },
    width: 1122,
    height: 1402,
  },
  {
    id: 'accessories',
    title: { en: 'Accessories', ar: 'الإكسسوارات' },
    width: 1254,
    height: 1254,
  },
];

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

      <section id="home-paths" className="home-v2-paths section" aria-labelledby="home-paths-title">
        <div className="container">
          <h2 id="home-paths-title" className="sr-only">
            {pick({ en: 'Training and shop', ar: 'التدريب والمتجر' })}
          </h2>
          <div className="home-v2-path-grid">
            {pathways.map((path) => (
              <Link to={path.href} className="home-v2-path" key={path.id} data-path={path.id}>
                <img
                  srcSet={path.sources}
                  sizes="(max-width: 700px) max(100vw, 480px), max(52vw, 480px)"
                  src={path.image}
                  alt=""
                  loading="lazy"
                  fetchpriority="low"
                  decoding="async"
                  width={path.width}
                  height={path.height}
                />
                <span className="home-v2-path-content">
                  <strong>{pick(path.title)}</strong>
                  <Icon name="arrow" />
                </span>
              </Link>
            ))}
            <div
              className="home-v2-gear-editorial"
              role="group"
              aria-label={pick({ en: 'Shop by collection', ar: 'مجموعات المتجر' })}
            >
              {collections.map(({ id, title, width, height }) => (
                <Link key={id} to={'/shop/' + id} className="home-v2-gear-tile">
                  <img
                    src={'/images/categories/' + id + '-hero-player.webp'}
                    alt=""
                    width={width}
                    height={height}
                    loading="lazy"
                    fetchpriority="low"
                    decoding="async"
                  />
                  <span className="home-v2-gear-tile-content">
                    <strong>{pick(title)}</strong>
                    <Icon name="arrow" />
                  </span>
                </Link>
              ))}
            </div>
          </div>
        </div>
      </section>
      <DeferredHomeContent />
    </>
  );
}

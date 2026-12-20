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
    href: '/online-training',
    image: '/images/training/full-body-strength.webp',
    sources:
      '/images/training/full-body-strength.opt.webp 960w, /images/training/full-body-strength.webp 1408w',
    width: 1408,
    height: 768,
    title: { en: 'Online training', ar: 'التدريب أونلاين' },
  },
  {
    id: 'culture',
    href: '/shop',
    image: '/images/categories/courtside-bench.webp',
    sources:
      '/images/categories/courtside-bench-mobile.webp 1000w, /images/categories/courtside-bench.webp 1600w',
    width: 1600,
    height: 900,
    title: { en: 'Academy shop', ar: 'متجر الأكاديمية' },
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
                <span className="home-v2-path-shade" aria-hidden="true" />
                <span className="home-v2-path-content">
                  <strong>{pick(path.title)}</strong>
                  <span className="home-v2-path-action">
                    <Icon name="arrow" size={18} />
                  </span>
                </span>
              </Link>
            ))}
          </div>
        </div>
      </section>

      <section className="home-v2-gear-feature section" aria-labelledby="home-gear-feature-title">
        <div className="container">
          <div className="home-v2-gear-feature-head">
            <h2 id="home-gear-feature-title" className="section-title">
              {pick({ en: 'Shop by collection', ar: 'مجموعات المتجر' })}
            </h2>
          </div>
          <div className="home-v2-gear-editorial">
            <Link to="/shop/clothing" className="home-v2-gear-tile home-v2-gear-tile--clothing">
              <img
                src="/images/categories/clothing-hero-player.webp"
                alt=""
                width="1122"
                height="1402"
                loading="lazy"
                fetchpriority="low"
                decoding="async"
              />
              <span className="home-v2-gear-tile-shade" aria-hidden="true" />
              <span className="home-v2-gear-tile-content">
                <strong>{pick({ en: 'Academy apparel', ar: 'ملابس الأكاديمية' })}</strong>
                <Icon name="arrow" size={24} />
              </span>
            </Link>
            <Link
              to="/shop/accessories"
              className="home-v2-gear-tile home-v2-gear-tile--accessories"
            >
              <img
                src="/images/categories/accessories-hero-player.webp"
                alt=""
                width="1254"
                height="1254"
                loading="lazy"
                fetchpriority="low"
                decoding="async"
              />
              <span className="home-v2-gear-tile-shade" aria-hidden="true" />
              <span className="home-v2-gear-tile-content">
                <strong>{pick({ en: 'Accessories', ar: 'الإكسسوارات' })}</strong>
                <Icon name="arrow" size={24} />
              </span>
            </Link>
          </div>
        </div>
      </section>

      <DeferredHomeContent />
    </>
  );
}

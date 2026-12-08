import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLanguage } from '../../context/LanguageContext';
import Icon from '../icons/Icon';

const FILM = '/media/hero/lha-hero.mp4';

export default function CinematicHero() {
  const { pick } = useLanguage();
  const video = useRef(null);
  const [started, setStarted] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const element = video.current;
    const motion = window.matchMedia('(prefers-reduced-motion: no-preference)');
    const canPreview = window.matchMedia('(min-width: 900px) and (hover: hover)').matches;
    if (!canPreview || !motion.matches || navigator.connection?.saveData) return;
    element.src = FILM;
    element.play().catch(() => {}); // The play button also works when autoplay is blocked.
    const respectMotion = () => { if (!motion.matches) element.pause(); };
    motion.addEventListener('change', respectMotion);
    return () => {
      element.pause();
      motion.removeEventListener('change', respectMotion);
    };
  }, []);

  const reportFailure = () => {
    setStarted(false);
    setPlaying(false);
    setLoading(false);
    setFailed(true);
  };

  const togglePlayback = async () => {
    const element = video.current;
    if (!element || loading) return;
    if (playing) {
      element.pause();
      return;
    }
    setFailed(false);
    setLoading(true);
    // Assign the source only after a visitor asks to play. Keep play() in the
    // same gesture so mobile browsers can authorize playback.
    if (!element.getAttribute('src') || element.error) element.src = FILM;
    try {
      await element.play();
    } catch {
      reportFailure();
    }
  };

  const filmLabel = playing
    ? pick({ en: 'Pause film', ar: 'وقّف الفيديو مؤقتاً' })
    : failed
      ? pick({ en: 'Retry film', ar: 'جرّب تشغيل الفيديو من جديد' })
      : pick({ en: 'Watch the film', ar: 'شوف الفيديو' });

  return (
    <section
      className="hero cinematic-hero home-v2-hero"
      aria-label={pick({ en: 'Libya Hoops Academy', ar: 'ليبيا هوبس أكاديمي' })}
    >
      <div className="hero-media" aria-hidden="true">
        <picture className="hero-poster-picture">
          <source media="(max-width: 767px)" srcSet="/media/hero/lha-hero-poster-mobile.webp" />
          <img
            className="hero-poster"
            src="/media/hero/lha-hero-poster.webp"
            alt=""
            width="1940"
            height="1024"
            fetchPriority="high"
            decoding="async"
          />
        </picture>
        <video
          ref={video}
          className={started ? 'hero-film is-visible' : 'hero-film'}
          loop
          muted
          playsInline
          preload="none"
          width="970"
          height="512"
          onPlaying={() => {
            setStarted(true);
            setPlaying(true);
            setLoading(false);
          }}
          onPause={() => setPlaying(false)}
          onEnded={() => setPlaying(false)}
          onError={reportFailure}
        />
      </div>

      <div className="container hero-inner">
        <p className="hero-kicker">
          {pick({ en: 'LIBYA HOOPS ACADEMY', ar: 'ليبيا هوبس أكاديمي' })}
        </p>
        <h1 className="hero-title display-title">
          {pick({
            en: (
              <>
                <span>BUILT TO</span>
                <br />
                <span className="outline">HOOP.</span>
              </>
            ),
            ar: (
              <>
                <span>طوّر</span>
                <br />
                <span className="outline">لعبتك.</span>
              </>
            ),
          })}
        </h1>
        <p className="hero-text">
          {pick({
            en: 'Online basketball training and gear built for the court.',
            ar: 'تدريب كرة سلة أونلاين ومستلزمات الأكاديمية للملعب.',
          })}
        </p>
        <div className="hero-actions home-v2-hero-actions">
          <Link to="/online-training" className="btn-primary block">
            {pick({ en: 'Explore training', ar: 'اكتشف التدريب' })}
          </Link>
          <Link to="/shop" className="home-v2-hero-shop">
            {pick({ en: 'Shop Academy Gear', ar: 'تسوّق منتجات الأكاديمية' })}
          </Link>
          <div className="hero-film-action">
            <button
              type="button"
              className="home-v2-film-button"
              onClick={togglePlayback}
              aria-busy={loading}
              aria-disabled={loading}
            >
              <Icon name={playing ? 'pause' : 'play'} size={19} />
              {loading ? pick({ en: 'Loading film…', ar: 'جاري تحميل الفيديو…' }) : filmLabel}
            </button>
            {failed && (
              <p className="hero-film-error" role="status">
                {pick({
                  en: 'Couldn’t play the film. You can try again.',
                  ar: 'الفيديو ما اشتغلش. تقدر تجرّب مرة ثانية.',
                })}
              </p>
            )}
          </div>
        </div>
      </div>

      <a className="hero-scroll" href="#home-paths">
        <span className="sr-only">
          {pick({ en: 'Explore training and store paths', ar: 'استكشف خيارات التدريب والمتجر' })}
        </span>
        <span className="hero-scroll-dot" aria-hidden="true" />
      </a>
    </section>
  );
}

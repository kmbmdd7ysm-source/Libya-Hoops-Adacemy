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
    const canPreview = window.matchMedia('(min-width: 900px) and (hover: hover) and (pointer: fine)').matches;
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
    // Keep manual playback inside the initiating gesture on mobile.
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
    <section className="court-hero" aria-label={pick({ en: 'Libya Hoops Academy', ar: 'ليبيا هوبس أكاديمي' })}>
      <div className="court-screen">
        <img src="/images/training/ball-handling.opt.webp" alt="" fetchPriority="high" />
        <video ref={video} className={started ? 'is-visible' : ''} loop muted playsInline preload="none"
          onPlaying={() => { setStarted(true); setPlaying(true); setLoading(false); }}
          onPause={() => setPlaying(false)} onError={reportFailure} />
        <button type="button" className="court-play" onClick={togglePlayback} disabled={loading}>
          <Icon name={playing ? 'pause' : 'play'} size={20} />
          {loading ? pick({ en: 'Loading…', ar: 'جارٍ التحميل…' }) : filmLabel}
        </button>
        {failed && <p role="status" className="court-film-error">{pick({ en: 'Film unavailable. Try again.', ar: 'تعذّر تشغيل الفيديو. جرّب مرة ثانية.' })}</p>}
      </div>
      <div className="court-intro">
        <p>{pick({ en: 'Libya Hoops Academy', ar: 'ليبيا هوبس أكاديمي' })}</p>
        <h1>{pick({ en: <>Built to<br /><em>hoop.</em></>, ar: <>طوّر<br /><em>لعبتك.</em></> })}</h1>
        <div className="court-links">
          <Link to="/online-training">{pick({ en: 'Explore training', ar: 'اكتشف التدريب' })}<Icon name="arrow" size={20}/></Link>
          <Link to="/shop">{pick({ en: 'Shop academy gear', ar: 'تسوّق منتجات الأكاديمية' })}</Link>
        </div>
      </div>
    </section>
  );
}

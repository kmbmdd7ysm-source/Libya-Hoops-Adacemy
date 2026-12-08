import { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { useLanguage } from '../../context/LanguageContext';
import Icon from '../icons/Icon';

export default function CinematicHero() {
  const { pick } = useLanguage();
  const video = useRef(null);

  useEffect(() => {
    const film = video.current;
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const connection = navigator.connection;
    let visible = true;
    let finished = false;
    const update = () => {
      if (motion.matches || connection?.saveData) {
        film.pause();
        film.classList.remove('is-visible');
        return;
      }
      if (!visible || document.hidden || finished) {
        film.pause();
        return;
      }
      if (!film.getAttribute('src')) film.src = '/media/hero/lha-hero.mp4#t=0,4.5';
      film.play().catch(() => {});
    };
    const stopAtEnd = () => {
      if (film.currentTime >= 4.45 || film.ended) {
        finished = true;
        film.pause();
      }
    };
    const observer = 'IntersectionObserver' in window ? new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      update();
    }) : null;
    observer?.observe(film);
    motion.addEventListener('change', update);
    connection?.addEventListener('change', update);
    document.addEventListener('visibilitychange', update);
    film.addEventListener('timeupdate', stopAtEnd);
    update();
    return () => {
      observer?.disconnect();
      motion.removeEventListener('change', update);
      connection?.removeEventListener('change', update);
      document.removeEventListener('visibilitychange', update);
      film.removeEventListener('timeupdate', stopAtEnd);
      film.pause();
    };
  }, []);

  return (
    <section className="court-opening">
      <img src="/images/training/ball-handling.opt.webp" fetchPriority="high" alt="" />
      <video ref={video} muted playsInline preload="none" aria-hidden="true"
        onPlaying={(event) => event.currentTarget.classList.add('is-visible')}
        onError={(event) => event.currentTarget.classList.remove('is-visible')} />
      <div className="court-opening-copy">
        <p>{pick({ en: 'Libya Hoops Academy', ar: 'ليبيا هوبس أكاديمي' })}</p>
        <h1>{pick({ en: 'Built to hoop.', ar: 'طوّر لعبتك.' })}</h1>
        <div className="opening-actions">
          <Link to="/online-training">{pick({ en: 'Explore training', ar: 'اكتشف التدريب' })}<Icon name="arrow" size={19} /></Link>
          <Link to="/shop">{pick({ en: 'Shop academy gear', ar: 'تسوّق منتجات الأكاديمية' })}</Link>
        </div>
      </div>
    </section>
  );
}

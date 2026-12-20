import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLanguage } from '../../context/LanguageContext';

const fallback = '/media/hero/lha-hero-poster.webp';

// Let <picture> select its source before WebKit sees the desktop fallback.
function attachPoster(image) {
  if (!image) return;
  // Reuse the starter's pending or decoded picture. Retry a failed load once on mount.
  if (image.getAttribute('src') !== fallback || (image.complete && !image.naturalWidth)) {
    image.src = fallback;
  }
}

// Some WebViews expose a read-only connection object, and older MediaQueryList
// implementations support only the paired addListener/removeListener API.
function watchChanges(source, update) {
  if (
    typeof source?.addEventListener === 'function' &&
    typeof source.removeEventListener === 'function'
  ) {
    source.addEventListener('change', update);
    return () => source.removeEventListener('change', update);
  }
  if (typeof source?.addListener === 'function' && typeof source.removeListener === 'function') {
    source.addListener(update);
    return () => source.removeListener(update);
  }
}

export default function CinematicHero() {
  const { pick } = useLanguage();
  const video = useRef(null);
  // The starter already attached the fallback to the assembled picture. Match
  // that attribute throughout hydration, even after the startup marker clears.
  // New client-only pictures still receive it from the ref after insertion.
  const [starterSrc] = useState(() =>
    globalThis.document?.getElementById('root')?.hasAttribute('data-home-hydrating')
      ? fallback
      : undefined,
  );

  useEffect(() => {
    const film = video.current;
    if (typeof window.matchMedia !== 'function') return;
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (!motion) return;
    const connection = navigator.connection;
    // Restored tabs may open below the hero. Wait for the first visibility
    // sample before requesting the film, and let the selected poster paint first.
    let visible = typeof window.IntersectionObserver !== 'function';
    let disposed = false;
    let frame = null;
    let finished = false;
    // Intersection can fire before the selected responsive image is decoded.
    // Avoid competing with that first paint for a video decoder or bandwidth.
    const poster = film.previousElementSibling?.querySelector('.hero-poster');
    let waiting = false;
    let decodeDeadline;
    const posterReady = () => {
      if (!waiting) return;
      waiting = false;
      clearTimeout(decodeDeadline);
      if (!disposed) update();
    };
    const play = () => {
      frame = null;
      if (
        disposed ||
        !visible ||
        document.hidden ||
        motion.matches ||
        connection?.saveData ||
        finished
      )
        return;
      if (!film.getAttribute('src')) {
        // Reuse the already decoded responsive image inside the native player.
        // This also keeps a frame visible while the first video frame is decoded.
        if (poster?.naturalWidth && poster.currentSrc) film.poster = poster.currentSrc;
        film.src = '/media/hero/lha-hero.mp4#t=0,4.5';
      }
      film.play()?.catch(() => {});
    };
    const update = () => {
      if (disposed) return;
      if (motion.matches || connection?.saveData) {
        film.pause();
        film.classList.remove('is-visible');
        return;
      }
      if (!visible || document.hidden || finished) {
        film.pause();
        return;
      }
      if (!waiting && frame === null && film.paused) frame = requestAnimationFrame(play);
    };
    const stopAtEnd = () => {
      if (film.currentTime >= 4.45 || film.ended) {
        finished = true;
        film.pause();
      }
    };
    if (typeof poster?.decode === 'function' && !poster.complete) {
      waiting = true;
      // A stalled image must never block playback indefinitely.
      decodeDeadline = setTimeout(posterReady, 1200);
      Promise.resolve()
        .then(() => poster.decode())
        .then(posterReady, posterReady);
    }
    const observer =
      typeof window.IntersectionObserver === 'function'
        ? new IntersectionObserver(([entry]) => {
            visible = entry.isIntersecting;
            update();
          })
        : null;
    observer?.observe(film);
    const stopMotion = watchChanges(motion, update);
    const stopConnection = watchChanges(connection, update);
    document.addEventListener('visibilitychange', update);
    film.addEventListener('timeupdate', stopAtEnd);
    update();
    return () => {
      disposed = true;
      waiting = false;
      clearTimeout(decodeDeadline);
      if (frame !== null) cancelAnimationFrame(frame);
      observer?.disconnect();
      stopMotion?.();
      stopConnection?.();
      document.removeEventListener('visibilitychange', update);
      film.removeEventListener('timeupdate', stopAtEnd);
      film.pause();
    };
  }, []);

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
            ref={attachPoster}
            src={starterSrc}
            alt=""
            width="1940"
            height="1024"
            fetchpriority="high"
            decoding="async"
          />
        </picture>
        <video
          ref={video}
          className="hero-film"
          muted
          playsInline
          preload="none"
          width="970"
          height="512"
          onPlaying={(event) => event.currentTarget.classList.add('is-visible')}
          onError={(event) => event.currentTarget.classList.remove('is-visible')}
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
            {pick({ en: 'Online Training', ar: 'التدريب أونلاين' })}
          </Link>
          <Link to="/shop" className="btn-secondary block">
            {pick({ en: 'Shop Academy Gear', ar: 'تسوّق منتجات الأكاديمية' })}
          </Link>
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

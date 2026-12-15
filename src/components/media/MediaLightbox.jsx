import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLanguage } from '../../context/LanguageContext';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import Icon from '../icons/Icon';

/**
 * @typedef {{
 *   items: string[],
 *   index?: number,
 *   onClose: () => void,
 *   onIndexChange?: (next: number) => void,
 *   label?: string,
 *   triggerRef: {current: HTMLElement | null}
 * }} ViewerProps
 * @param {ViewerProps & {open: boolean}} props
 */
export default function MediaLightbox({ open, ...props }) {
  return open && props.items?.length ? createPortal(<Viewer {...props} />, document.body) : null;
}

/** @param {ViewerProps} props */
function Viewer({ onClose, items, index = 0, onIndexChange, label, triggerRef }) {
  const { t, pick, dir } = useLanguage();
  const panel = useRef(null);
  const stage = useRef(null);
  const swipe = useRef(null);
  const [zoom, setZoom] = useState(1);
  const [position, setPosition] = useState(index);
  useEffect(() => {
    setPosition(index);
    setZoom(1);
  }, [index]);
  const active = Math.max(0, Math.min(position, items.length - 1));
  const several = items.length > 1;
  useDialogFocus(true, panel, onClose, { initial: '.lightbox-close', trigger: triggerRef });

  useLayoutEffect(() => {
    const node = stage.current;
    node.scrollLeft = (node.scrollWidth - node.clientWidth) / 2;
    node.scrollTop = (node.scrollHeight - node.clientHeight) / 2;
  }, [zoom, active]);

  useLayoutEffect(() => {
    const node = stage.current;
    function keepHorizontalSwipe(event) {
      if (!swipe.current || !event.cancelable || event.touches.length !== 1) return;
      const touch = event.touches[0];
      const dx = Math.abs(touch.clientX - swipe.current.x);
      const dy = Math.abs(touch.clientY - swipe.current.y);
      if (dx > 6 && dx > 2 * dy) event.preventDefault();
    }
    node.addEventListener('touchmove', keepHorizontalSwipe, { passive: false });
    return () => node.removeEventListener('touchmove', keepHorizontalSwipe);
  }, []);

  function move(step) {
    const next = (active + step + items.length) % items.length;
    setPosition(next);
    setZoom(1);
    onIndexChange?.(next);
  }
  const imageCount = pick({
    en: `Image ${active + 1} of ${items.length}`,
    ar: `الصورة ${active + 1} من ${items.length}`,
  });
  return (
    <div
      className="media-lightbox academy-viewer"
      role="dialog"
      aria-modal="true"
      aria-label={label || pick({ en: 'Image gallery', ar: 'معرض الصور' })}
      ref={panel}
      dir={dir}
      tabIndex={-1}
      onKeyDown={(event) => {
        if (!several || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
        event.preventDefault();
        move((event.key === 'ArrowRight') === (dir === 'ltr') ? 1 : -1);
      }}
    >
      <div className="viewer-heading">
        <span>{label}</span>
        <button
          type="button"
          className="lightbox-close"
          onClick={onClose}
          aria-label={t.common.close}
        >
          <Icon name="close" />
        </button>
      </div>
      <div
        className="lightbox-stage"
        ref={stage}
        dir="ltr"
        onTouchStart={(event) => {
          const touch = event.touches[0];
          swipe.current =
            several && zoom === 1 && event.touches.length === 1
              ? { x: touch.clientX, y: touch.clientY }
              : null;
        }}
        onTouchCancel={() => {
          swipe.current = null;
        }}
        onTouchEnd={(event) => {
          const start = swipe.current;
          swipe.current = null;
          if (!start || event.touches.length) return;
          const touch = event.changedTouches[0];
          const dx = touch.clientX - start.x;
          if (Math.abs(dx) >= 50 && Math.abs(dx) > 2 * Math.abs(touch.clientY - start.y)) {
            move(dx < 0 === (dir === 'ltr') ? 1 : -1);
          }
        }}
        onDoubleClick={() => setZoom(zoom === 1 ? 2 : 1)}
        onWheel={(event) => {
          if (!event.deltaY || event.ctrlKey) return;
          setZoom((value) => Math.max(1, Math.min(3, value + (event.deltaY < 0 ? 0.25 : -0.25))));
        }}
      >
        <div
          className="viewer-canvas"
          style={{ width: `${zoom * 100}%`, height: `${zoom * 100}%` }}
        >
          <img
            src={items[active]}
            alt={label ? `${label} · ${imageCount}` : imageCount}
            width="1600"
            height="2000"
            draggable="false"
            decoding="async"
          />
        </div>
      </div>
      <div className="viewer-controls">
        <div className="viewer-pages">
          {several && (
            <button type="button" onClick={() => move(-1)} aria-label={t.a11y.prevImage}>
              <Icon name="previous" />
            </button>
          )}
          <span aria-live="polite" aria-atomic="true">
            <span className="sr-only">{imageCount}</span>
            <bdi dir="ltr" aria-hidden="true">
              {active + 1} / {items.length}
            </bdi>
          </span>
          {several && (
            <button type="button" onClick={() => move(1)} aria-label={t.a11y.nextImage}>
              <Icon name="next" />
            </button>
          )}
        </div>
        <div className="viewer-zoom">
          <button
            type="button"
            disabled={zoom <= 1}
            onClick={() => setZoom(Math.max(1, zoom - 0.25))}
            aria-label={pick({ en: 'Zoom out', ar: 'تصغير الصورة' })}
          >
            <Icon name="minus" />
          </button>
          <output dir="ltr" aria-label={pick({ en: 'Zoom level', ar: 'مستوى التكبير' })}>
            {Math.round(zoom * 100)}%
          </output>
          <button
            type="button"
            disabled={zoom >= 3}
            onClick={() => setZoom(Math.min(3, zoom + 0.25))}
            aria-label={pick({ en: 'Zoom in', ar: 'تكبير الصورة' })}
          >
            <Icon name="plus" />
          </button>
        </div>
      </div>
    </div>
  );
}

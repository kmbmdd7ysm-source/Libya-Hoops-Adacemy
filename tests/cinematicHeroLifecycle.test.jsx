import { cleanup, fireEvent, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { LanguageProvider } from '../src/context/LanguageContext';
import CinematicHero from '../src/components/experience/CinematicHero';

let observer, frames, play, pause;
function mount(options) {
  const view = render(
    <MemoryRouter>
      <LanguageProvider>
        <CinematicHero />
      </LanguageProvider>
    </MemoryRouter>,
    options,
  );
  return { ...view, video: view.container.querySelector('video') };
}
function sample(isIntersecting) {
  observer.callback([{ isIntersecting }]);
}
function frame() {
  const [id, callback] = frames.entries().next().value;
  frames.delete(id);
  callback();
}
beforeEach(() => {
  observer = null;
  frames = new Map();
  let id = 0;
  vi.stubGlobal('requestAnimationFrame', (callback) => {
    frames.set(++id, callback);
    return id;
  });
  vi.stubGlobal('cancelAnimationFrame', (key) => frames.delete(key));
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(callback) {
        observer = this;
        this.callback = callback;
        this.observe = vi.fn();
        this.disconnect = vi.fn();
      }
    },
  );
  play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
  pause = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it.each([
  ['pending', false, 0, 0],
  ['loaded', true, 720, 0],
  ['failed', true, 0, 1],
])(
  'hydrates the existing %s picture and retries only a failed load',
  (_, complete, width, writes) => {
    vi.stubGlobal('matchMedia', undefined);
    // The starter only renders an anonymous, English first visit.
    localStorage.removeItem('lha-language');
    sessionStorage.removeItem('lha-language');
    const initial = mount();
    const container = initial.container.cloneNode(true);
    // cloneNode drops the live muted property, unlike the parsed starter video.
    container.querySelector('video').muted = initial.video.muted;
    initial.unmount();
    container.id = 'root';
    container.setAttribute('data-home-hydrating', '');
    document.body.append(container);
    const poster = container.querySelector('.hero-poster');
    Object.defineProperties(poster, {
      complete: { value: complete },
      naturalWidth: { value: width },
    });
    const assign = vi.spyOn(HTMLImageElement.prototype, 'src', 'set');
    const errors = vi.spyOn(console, 'error');
    mount({ container, hydrate: true });
    expect(errors).not.toHaveBeenCalled();
    expect(container).not.toHaveAttribute('data-home-hydrating');
    expect(container.querySelector('.hero-poster')).toBe(poster);
    expect(poster).toHaveAttribute('src', '/media/hero/lha-hero-poster.webp');
    expect(assign).toHaveBeenCalledTimes(writes);
    if (writes) expect(assign).toHaveBeenCalledWith('/media/hero/lha-hero-poster.webp');
  },
);

it.each([undefined, () => null])(
  'keeps the poster when motion settings are unavailable %#',
  (query) => {
    vi.stubGlobal('matchMedia', query);
    const view = mount();
    expect(view.container.querySelector('picture img')).toHaveAttribute(
      'src',
      '/media/hero/lha-hero-poster.webp',
    );
    expect(view.video).not.toHaveAttribute('src');
    expect(observer).toBeNull();
    expect(frames.size).toBe(0);
  },
);

it('honors a legacy motion listener, a read-only saveData flag and teardown after a queued frame', () => {
  const motion = { matches: false, addListener: vi.fn(), removeListener: vi.fn() };
  const connection = { saveData: true, addEventListener: vi.fn() };
  vi.stubGlobal('matchMedia', () => motion);
  vi.stubGlobal('navigator', { connection });
  const view = mount();
  expect(observer.observe).toHaveBeenCalledWith(view.video);
  sample(true);
  expect(frames.size).toBe(0);
  expect(connection.addEventListener).not.toHaveBeenCalled();
  const update = motion.addListener.mock.calls[0][0];
  connection.saveData = false;
  update();
  expect(frames.size).toBe(1);
  motion.matches = true;
  update();
  frame();
  expect(play).not.toHaveBeenCalled();
  motion.matches = false;
  update();
  expect(frames.size).toBe(1);
  view.unmount();
  expect(motion.removeListener).toHaveBeenCalledWith(update);
  expect(observer.disconnect).toHaveBeenCalledOnce();
  expect(frames.size).toBe(0);
  sample(true);
  expect(frames.size).toBe(0);
  expect(play).not.toHaveBeenCalled();
});

it('withdraws playback on visibility changes and removes the exact modern subscriptions', () => {
  const motion = { matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() };
  const connection = { saveData: false, addEventListener: vi.fn(), removeEventListener: vi.fn() };
  vi.stubGlobal('matchMedia', () => motion);
  vi.stubGlobal('navigator', { connection });
  const view = mount();
  sample(true);
  sample(false);
  frame();
  expect(view.video).not.toHaveAttribute('src');
  sample(true);
  frame();
  expect(play).toHaveBeenCalledOnce();
  fireEvent.playing(view.video);
  expect(view.video).toHaveClass('is-visible');
  connection.saveData = true;
  connection.addEventListener.mock.calls[0][1]();
  expect(view.video).not.toHaveClass('is-visible');
  connection.saveData = false;
  sample(true);
  frame();
  view.video.currentTime = 4.5;
  fireEvent.timeUpdate(view.video);
  sample(true);
  expect(frames.size).toBe(0);
  view.unmount();
  for (const source of [motion, connection])
    expect(source.removeEventListener).toHaveBeenCalledWith(
      'change',
      source.addEventListener.mock.calls[0][1],
    );
  pause.mockClear();
  document.dispatchEvent(new Event('visibilitychange'));
  expect(pause).not.toHaveBeenCalled();
});

it('supports static media preferences without an observer or a playback promise', () => {
  vi.stubGlobal('IntersectionObserver', undefined);
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  play.mockReturnValueOnce(undefined);
  const view = mount();
  frame();
  fireEvent.error(view.video);
  expect(view.video).not.toHaveClass('is-visible');
  expect(play).toHaveBeenCalledOnce();
});

it('coalesces visibility callbacks and can recover from a denied autoplay request', async () => {
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  play.mockRejectedValueOnce(new DOMException('Blocked', 'NotAllowedError'));
  const { video } = mount();
  sample(true);
  sample(true);
  expect(frames.size).toBe(1);
  frame();
  await Promise.resolve();
  expect(video).not.toHaveClass('is-visible');
  sample(false);
  sample(true);
  frame();
  fireEvent.playing(video);
  expect(play).toHaveBeenCalledTimes(2);
  expect(video).toHaveClass('is-visible');
  pause.mockClear();
  video.currentTime = 1;
  fireEvent.timeUpdate(video);
  expect(pause).not.toHaveBeenCalled();
});

it.each(['loaded', 'error', 'deadline', 'unmounted'])(
  'coordinates first paint and video while the poster is pending (%s)',
  async (result) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const old = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'decode');
    let resolve, reject;
    const decoding = new Promise((yes, no) => {
      resolve = yes;
      reject = no;
    });
    const decode = vi.fn(() => decoding);
    Object.defineProperty(HTMLImageElement.prototype, 'decode', {
      configurable: true,
      value: decode,
    });
    try {
      vi.stubGlobal('matchMedia', () => ({ matches: false }));
      const view = mount();
      sample(true);
      await Promise.resolve();
      expect(decode).toHaveBeenCalledOnce();
      expect(view.video).not.toHaveAttribute('src');
      expect(frames.size).toBe(0);
      if (result === 'unmounted') view.unmount();
      if (result === 'deadline') await vi.advanceTimersByTimeAsync(1200);
      if (result === 'error') reject(new Error('Broken poster'));
      else resolve();
      await vi.advanceTimersByTimeAsync(0);
      if (result === 'unmounted') {
        expect(frames.size).toBe(0);
        expect(play).not.toHaveBeenCalled();
      } else {
        expect(frames.size).toBe(1);
        frame();
        expect(play).toHaveBeenCalledOnce();
        expect(view.video.src).toContain('lha-hero.mp4');
      }
    } finally {
      if (old) Object.defineProperty(HTMLImageElement.prototype, 'decode', old);
      else delete HTMLImageElement.prototype.decode;
      vi.useRealTimers();
    }
  },
);

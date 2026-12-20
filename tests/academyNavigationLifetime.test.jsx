import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createMemoryRouter, Link, RouterProvider, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ScrollToTop from '../src/components/layout/ScrollToTop';
import ViewportGuard from '../src/components/layout/ViewportGuard';
import RouteExperience from '../src/components/experience/RouteExperience';
import HeroDepth from '../src/components/experience/HeroDepth';
import { LanguageProvider, useLanguage } from '../src/context/LanguageContext';

let router;
const restore = [];
function property(object, key, value) {
  const original = Object.getOwnPropertyDescriptor(object, key);
  Object.defineProperty(object, key, { value, writable: true, configurable: true });
  restore.push(() => {
    if (original) Object.defineProperty(object, key, original);
    else delete object[key];
  });
}

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame'],
  });
  property(history, 'scrollRestoration', 'auto');
  vi.stubGlobal('scrollX', 0);
  vi.stubGlobal('scrollY', 0);
  vi.stubGlobal(
    'scrollTo',
    vi.fn(({ left, top }) => {
      window.scrollY = top;
      if (left !== undefined) window.scrollX = left;
    }),
  );
});

afterEach(() => {
  cleanup();
  router?.dispose();
  router = undefined;
  while (restore.length) restore.pop()();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function visit(element, path = '/') {
  router = createMemoryRouter([{ path: '*', element }], { initialEntries: [path] });
  return render(<RouterProvider router={router} />);
}

const go = (to) =>
  act(async () => {
    await router.navigate(to);
  });
function scroll(y) {
  window.scrollY = y;
  fireEvent.scroll(window);
}

function observe(name) {
  const listeners = new Set();
  vi.stubGlobal(
    name,
    class {
      constructor(listener) {
        this.listener = listener;
      }
      observe() {
        listeners.add(this.listener);
      }
      disconnect() {
        listeners.delete(this.listener);
      }
    },
  );
  return {
    listeners,
    notify: (event) => listeners.forEach((listener) => listener([event])),
  };
}

describe('navigation and history restoration', () => {
  it('keeps pre-hydration scrolling and anchor navigation, restoring positions only on back/forward', async () => {
    window.scrollY = 264;
    const view = visit(<ScrollToTop />);
    expect(history.scrollRestoration).toBe('manual');
    expect(window.scrollTo).not.toHaveBeenCalled();
    await go('/programs');
    expect(window.scrollY).toBe(0);
    scroll(612);
    fireEvent.click(document.body);
    await go('/about#history');
    expect(window.scrollY).toBe(612);
    scroll(40);
    await go(-1);
    expect(window.scrollY).toBe(612);
    await go(-1);
    expect(window.scrollY).toBe(264);
    await go(1);
    expect(window.scrollY).toBe(612);
    view.unmount();
    expect(history.scrollRestoration).toBe('auto');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('evicts the oldest scroll record after 200 newer entries without dropping recent history', async () => {
    window.scrollY = 110;
    visit(<ScrollToTop />);
    await go('/shop/1');
    scroll(240);
    for (let i = 2; i <= 200; i++) await go('/shop/' + i);
    await go(-199);
    expect(window.scrollY).toBe(240);
    await go(-1);
    expect(window.scrollY).toBe(0);
  });

  it('realigns a saved product when the listing changes height, then releases layout ownership', async () => {
    const resize = observe('ResizeObserver');
    // The fixture identifiers only contain plain ASCII. jsdom lacks CSS.escape.
    vi.stubGlobal('CSS', { escape: (value) => value });
    let top = 840;
    function Catalog() {
      const { pathname } = useLocation();
      return (
        <>
          <ScrollToTop />
          <main>
            {pathname === '/shop' && (
              <article data-catalog-entry="jersey">
                <Link
                  to="/products/jersey"
                  data-catalog-link="detail"
                  onClick={() => scroll(705)}
                  ref={(link) => {
                    if (link) link.getBoundingClientRect = () => ({ top: top - window.scrollY });
                  }}
                >
                  <span>Jersey</span>
                </Link>
              </article>
            )}
          </main>
        </>
      );
    }
    visit(<Catalog />, '/shop');
    scroll(700);
    await act(async () => {
      fireEvent.click(screen.getByText('Jersey'));
    });
    expect(window.scrollY).toBe(0);
    top += 64;
    await go(-1);
    vi.advanceTimersByTime(16);
    expect(window.scrollY).toBe(764);
    top -= 19;
    resize.notify();
    expect(window.scrollY).toBe(745);
    top += 25;
    vi.advanceTimersByTime(1184);
    expect(window.scrollY).toBe(770);
    expect(resize.listeners.size).toBe(0);
    top += 120;
    resize.notify();
    expect(window.scrollY).toBe(770);
  });

  it.each(['wheel', 'touchstart', 'keydown', 'pointerdown'])(
    'respects %s while fonts and layout updates are pending',
    async (type) => {
      const resize = observe('ResizeObserver');
      const fonts = Promise.withResolvers();
      property(document, 'fonts', { ready: fonts.promise });
      visit(<ScrollToTop />, '/shop');
      scroll(850);
      await go('/cart');
      await go(-1);
      expect(window.scrollY).toBe(850);
      window.dispatchEvent(new Event(type));
      scroll(376);
      fonts.resolve();
      await fonts.promise;
      resize.notify();
      vi.advanceTimersByTime(1300);
      expect(window.scrollY).toBe(376);
      expect(resize.listeners.size).toBe(0);
      await go('/account');
      await go(-1);
      expect(window.scrollY).toBe(376);
    },
  );

  it('recovers a temporarily clipped scroll on font readiness without resize observers', async () => {
    vi.stubGlobal('ResizeObserver', undefined);
    const fonts = Promise.withResolvers();
    property(document, 'fonts', { ready: fonts.promise });
    visit(<ScrollToTop />, '/events');
    scroll(612);
    await go('/about');
    await go(-1);
    vi.advanceTimersByTime(16);
    scroll(33);
    fonts.resolve();
    await fonts.promise;
    expect(window.scrollY).toBe(612);
    await go('/help');
    vi.advanceTimersByTime(1200);
    expect(window.scrollY).toBe(0);
  });
});

// Preserve the host document and preferences when using the real language provider.
function withLanguage(children) {
  for (const el of [document.body, document.documentElement]) {
    for (const key of ['lang', 'dir']) {
      const value = el.getAttribute(key);
      restore.push(() => (value === null ? el.removeAttribute(key) : el.setAttribute(key, value)));
    }
  }
  for (const storage of [localStorage, sessionStorage]) {
    const key = 'lha-language';
    const original = storage.getItem(key);
    storage.removeItem(key);
    restore.push(() =>
      original === null ? storage.removeItem(key) : storage.setItem(key, original),
    );
  }
  return visit(<LanguageProvider>{children}</LanguageProvider>);
}

function Navigation() {
  const { pathname } = useLocation();
  const { lang, setLang } = useLanguage();
  const heading = lang === 'ar' ? 'دليل المقاسات' : 'Size  guide';
  return (
    <>
      <button onClick={() => setLang('ar')}>Arabic</button>
      <RouteExperience>
        {pathname === '/waiting' ? (
          <span>Loading</span>
        ) : (
          <h1
            ref={(el) => {
              // jsdom does not implement innerText for plain headings.
              if (el && el.innerText === undefined)
                Object.defineProperty(el, 'innerText', { get: () => el.textContent });
            }}
          >
            {heading}
          </h1>
        )}
      </RouteExperience>
    </>
  );
}

describe('accessible route transitions', () => {
  it('announces translated headings, leaving keyboard focus with the language selector', async () => {
    withLanguage(<Navigation />);
    const live = document.querySelector('#route-announcer');
    expect(live).toHaveAttribute('aria-live', 'polite');
    expect(live).toHaveAttribute('aria-atomic', 'true');
    expect(live.textContent).toBe('Size guide');
    expect(screen.getByRole('heading')).not.toHaveFocus();
    const button = screen.getByRole('button');
    button.focus();
    fireEvent.click(button);
    expect(live.textContent).toBe('دليل المقاسات');
    expect(document.documentElement.dir).toBe('rtl');
    expect(button).toHaveFocus();
    await go('/size-guide');
    vi.advanceTimersByTime(16);
    expect(screen.getByRole('heading')).toHaveFocus();
    expect(screen.getByRole('heading').parentElement).toHaveClass('route-enter');
  });

  it.each(['unchanged', 'moved', 'modal'])('announces late content with %s focus', async (mode) => {
    withLanguage(<Navigation />);
    const live = document.querySelector('#route-announcer');
    await go('/waiting');
    expect(live).toBeEmptyDOMElement();
    const button = screen.getByRole('button');
    if (mode === 'moved') button.focus();
    if (mode === 'modal') {
      const dialog = document.createElement('aside');
      dialog.setAttribute('role', 'dialog');
      dialog.setAttribute('aria-modal', 'true');
      document.body.append(dialog);
      restore.push(() => dialog.remove());
    }
    await act(async () => {
      screen.getByText('Loading').after(document.createElement('progress'));
    });
    expect(live).toBeEmptyDOMElement();
    const heading = document.createElement('h1');
    heading.textContent = '  Order   history ';
    property(heading, 'innerText', heading.textContent);
    const focus = vi.spyOn(heading, 'focus');
    await act(async () => {
      screen.getByText('Loading').replaceWith(heading);
    });
    expect(live.textContent).toBe('Order history');
    if (mode === 'unchanged') {
      expect(focus).toHaveBeenCalledWith({ preventScroll: true });
      expect(heading).toHaveFocus();
    } else {
      expect(focus).not.toHaveBeenCalled();
      if (mode === 'moved') expect(button).toHaveFocus();
    }
  });

  it('ignores headings resolving after their route has been replaced', async () => {
    withLanguage(<Navigation />);
    await go('/waiting');
    const staleShell = screen.getByText('Loading').parentElement;
    await go('/size-guide');
    await act(async () => {
      const late = document.createElement('h1');
      property(late, 'innerText', 'Obsolete');
      staleShell.append(late);
    });
    expect(document.querySelector('#route-announcer').textContent).toBe('Size guide');
    expect(screen.getByRole('heading')).toHaveFocus();
  });

  it('avoids unnecessary frame work on a stable viewport without a visual viewport API', () => {
    vi.stubGlobal('visualViewport', undefined);
    const view = withLanguage(<ViewportGuard />);
    window.dispatchEvent(new Event('resize'));
    expect(window.scrollTo).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
    view.unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('repairs document drift without shifting vertical scroll or nested carousels', () => {
    const viewport = new EventTarget();
    vi.stubGlobal('visualViewport', viewport);
    window.scrollX = 14;
    window.scrollY = 311;
    const view = withLanguage(
      <>
        <ViewportGuard />
        <section aria-label="Carousel" />
      </>,
    );
    const carousel = screen.getByRole('region');
    carousel.scrollLeft = 210;
    expect(window.scrollTo).toHaveBeenCalledWith({ left: 0, top: 311, behavior: 'auto' });
    vi.advanceTimersByTime(16);
    expect(window.scrollTo).toHaveBeenCalledTimes(1);
    document.body.scrollLeft = 13;
    document.documentElement.scrollLeft = 9;
    viewport.dispatchEvent(new Event('resize'));
    expect(document.body.scrollLeft).toBe(0);
    expect(document.documentElement.scrollLeft).toBe(0);
    expect(carousel.scrollLeft).toBe(210);
    window.scrollX = -13;
    window.dispatchEvent(new Event('orientationchange'));
    expect(window.scrollX).toBe(0);
    view.unmount();
    window.scrollX = 5;
    viewport.dispatchEvent(new Event('resize'));
    window.dispatchEvent(new Event('orientationchange'));
    window.dispatchEvent(new Event('resize'));
    expect(window.scrollX).toBe(5);
  });
});

describe('decorative canvas lifetime', () => {
  function mount(gl, reduced = false, cores = 8) {
    property(navigator, 'hardwareConcurrency', cores);
    vi.stubGlobal('matchMedia', (query) => ({
      matches: reduced && query === '(prefers-reduced-motion: reduce)',
    }));
    const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(gl);
    const view = render(<HeroDepth />);
    const canvas = view.container.querySelector('canvas');
    expect(canvas).toHaveAttribute('aria-hidden', 'true');
    return { canvas, view, getContext };
  }

  it.each([
    [true, 8],
    [false, 2],
  ])('avoids starting GPU work with reduced motion %s and %i cores', (reduced, cores) => {
    const { getContext } = mount(null, reduced, cores);
    expect(getContext).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not start a frame loop when the browser declines WebGL', () => {
    const { getContext } = mount(null);
    expect(getContext).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('bounds pixel density, suppresses hidden draws and releases the active loop on unmount', () => {
    const resize = observe('ResizeObserver');
    const visibility = observe('IntersectionObserver');
    property(document, 'hidden', false);
    vi.stubGlobal('devicePixelRatio', 3);
    const buffer = {},
      program = {};
    // No real GPU in jsdom. Observe resource lifetime and render scheduling.
    const gl = {
      TRIANGLES: 4,
      createBuffer: () => buffer,
      createProgram: () => program,
      createShader: () => ({}),
      getAttribLocation: () => 0,
      getUniformLocation: (_, key) => key,
      ...Object.fromEntries(
        [
          'shaderSource',
          'compileShader',
          'attachShader',
          'linkProgram',
          'useProgram',
          'bindBuffer',
          'bufferData',
          'enableVertexAttribArray',
          'vertexAttribPointer',
          'viewport',
          'uniform2f',
          'uniform1f',
          'drawArrays',
          'deleteProgram',
          'deleteBuffer',
        ].map((name) => [name, vi.fn()]),
      ),
    };
    const { view, canvas } = mount(gl);
    property(canvas, 'clientWidth', 800);
    property(canvas, 'clientHeight', 480);
    resize.notify();
    expect(gl.viewport).toHaveBeenLastCalledWith(0, 0, 1000, 600);
    vi.advanceTimersByTime(16);
    expect(gl.uniform2f).toHaveBeenLastCalledWith('r', 1000, 600);
    expect(gl.drawArrays).toHaveBeenCalledWith(gl.TRIANGLES, 0, 6);
    gl.drawArrays.mockClear();
    visibility.notify({ isIntersecting: false });
    vi.advanceTimersByTime(32);
    document.hidden = true;
    document.dispatchEvent(new Event('visibilitychange'));
    visibility.notify({ isIntersecting: true });
    vi.advanceTimersByTime(32);
    expect(gl.drawArrays).not.toHaveBeenCalled();
    document.hidden = false;
    document.dispatchEvent(new Event('visibilitychange'));
    vi.advanceTimersByTime(16);
    expect(gl.drawArrays).toHaveBeenCalledTimes(1);
    view.unmount();
    vi.advanceTimersByTime(48);
    expect(gl.drawArrays).toHaveBeenCalledTimes(1);
    expect(gl.deleteBuffer).toHaveBeenCalledWith(buffer);
    expect(gl.deleteProgram).toHaveBeenCalledWith(program);
    expect(visibility.listeners.size + resize.listeners.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });
});

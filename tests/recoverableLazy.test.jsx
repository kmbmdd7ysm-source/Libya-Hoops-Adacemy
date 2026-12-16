import { act, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { Component, Suspense } from 'react';
import { recoverableLazy, retryAsset } from '../src/utils/recoverableLazy';

const unreachable = new TypeError(
  'Failed to fetch dynamically imported module: /assets/example.js',
);
const fallback = () => <p>temporarily unavailable</p>;
const resolved = { default: ({ label }) => <p>{label}</p> };
const mount = (Panel) =>
  render(
    <>
      <input aria-label="draft" defaultValue="keep this" />
      <Suspense fallback={null}>
        <Panel label="restored" />
      </Suspense>
    </>,
  );

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('restores an offline import on reconnect, preserving surrounding form nodes and current props', async () => {
  const status = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  const subscribe = vi.spyOn(window, 'addEventListener');
  const load = vi.fn().mockRejectedValueOnce(unreachable).mockResolvedValue(resolved);
  const Panel = recoverableLazy(load, fallback);
  const view = mount(Panel);
  const draft = screen.getByRole('textbox');
  await screen.findByText('temporarily unavailable');
  await waitFor(() => expect(subscribe).toHaveBeenCalledWith('online', expect.any(Function)));
  expect(load).toHaveBeenCalledOnce();
  status.mockReturnValue(true);
  await act(async () => {
    window.dispatchEvent(new Event('online'));
    window.dispatchEvent(new Event('online'));
  });
  expect(screen.getByText('restored')).toBeVisible();
  expect(screen.getByRole('textbox')).toBe(draft);
  expect(draft).toHaveValue('keep this');
  view.unmount();
  mount(Panel);
  expect(screen.getByText('restored')).toBeVisible();
  expect(load).toHaveBeenCalledTimes(2);
});

it('bounds retries for a permanently missing chunk, cancelling listeners on navigation', async () => {
  vi.useFakeTimers();
  const load = vi.fn().mockRejectedValue(unreachable);
  const Panel = recoverableLazy(load, fallback);
  let view;
  await act(async () => {
    view = mount(Panel);
  });
  expect(screen.getByText('temporarily unavailable')).toBeVisible();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(60_000);
  });
  expect(load).toHaveBeenCalledTimes(2);
  view.unmount();
  window.dispatchEvent(new Event('online'));
  expect(load).toHaveBeenCalledTimes(2);
});

it('passes initial module and props through without any retry', async () => {
  const load = vi.fn().mockResolvedValue(resolved);
  const Panel = recoverableLazy(load);
  mount(Panel);
  await screen.findByText('restored');
  window.dispatchEvent(new Event('online'));
  expect(load).toHaveBeenCalledOnce();
});

it.each([false, true])(
  'propagates evaluation faults to React even after retry (%s)',
  async (retry) => {
    class Catch extends Component {
      state = { message: null };
      static getDerivedStateFromError(error) {
        return { message: error.message };
      }
      render() {
        return this.state.message || this.props.children;
      }
    }
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const load = vi.fn().mockRejectedValue(new Error('module evaluation'));
    if (retry) load.mockRejectedValueOnce(unreachable);
    const Panel = recoverableLazy(load);
    render(
      <Catch>
        <Suspense fallback={null}>
          <Panel />
        </Suspense>
      </Catch>,
    );
    expect(await screen.findByText('module evaluation', {}, { timeout: 3000 })).toBeVisible();
    expect(load).toHaveBeenCalledTimes(retry ? 2 : 1);
  },
);

it('does not render a late module on another page and reuses it after a deliberate return', async () => {
  vi.useFakeTimers();
  const late = Promise.withResolvers();
  const load = vi.fn().mockRejectedValueOnce(unreachable).mockReturnValue(late.promise);
  const Panel = recoverableLazy(load, fallback);
  let view;
  await act(async () => {
    view = mount(Panel);
  });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(500);
  });
  expect(load).toHaveBeenCalledTimes(2);
  view.unmount();
  await act(async () => late.resolve(resolved));
  expect(screen.queryByText('restored')).toBeNull();
  mount(Panel);
  expect(screen.getByText('restored')).toBeVisible();
  expect(load).toHaveBeenCalledTimes(2);
});

it.each([
  ['()=>preload(()=>import("./CartDrawer-a1B2c3D4.js"), deps)', './CartDrawer-a1B2c3D4.js'],
  ["()=>import( './HomePage-f_B2-3D4.js' )", './HomePage-f_B2-3D4.js'],
  ['()=>import("/assets/Foo-12345678.js")', null],
  ['()=>import("../Foo-12345678.js")', null],
  ['()=>import("https://example.invalid/Foo-12345678.js")', null],
  ['()=>import("./Foo-12345678.js?extra")', null],
  ['()=>import("./Foo.js")', null],
  ['()=>import("./Foo-12345678.js" + suffix)', null],
  ['()=>cond?import("./Foo-12345678.js"):import(elsewhere)', null],
  ['()=>cond?import("./Foo-12345678.js"):import("./Bar-12345678.js")', null],
  ['[native code]', null],
])('pins retries to a single compiled hashed sibling in %s', (source, expected) => {
  expect(retryAsset(source)).toBe(expected);
});

it('retries only the key in the trusted loader even when the network error names another URL', async () => {
  vi.useFakeTimers();
  const load = vi
    .fn()
    .mockRejectedValue(
      new TypeError(
        'Failed to fetch dynamically imported module: https://example.invalid/Different-deadbeef.js',
      ),
    );
  const native = Function.prototype.toString;
  vi.spyOn(Function.prototype, 'toString').mockImplementation(function () {
    return this === load ? '()=>import("./Fixture-1b2c3d4E.js")' : native.call(this);
  });
  vi.stubGlobal(
    'URL',
    class extends URL {
      get origin() {
        return window.location.origin;
      }
    },
  );
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const Panel = recoverableLazy(load, fallback);
  await act(async () => {
    mount(Panel);
  });
  expect(screen.getByText('temporarily unavailable')).toBeVisible();
  // The deliberately absent local fixture makes the attempted URL observable.
  // Cross-engine browser tests verify a successful download of the real asset.
  await expect(async () => {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
      await vi.dynamicImportSettled();
    });
  }).rejects.toThrow(/Fixture-1b2c3d4E\.js\?lha_retry=1/);
  expect(load).toHaveBeenCalledOnce();
});
it('gates shared styles across routes, coalesces retries, and releases listeners after failure or timeout', async () => {
  vi.useFakeTimers();
  const link = document.createElement('link');
  const href = '/assets/ReleaseHero-abcDEF12.css';
  link.rel = 'stylesheet';
  link.href = href;
  document.head.append(link);
  const first = vi
    .fn()
    .mockRejectedValueOnce(new Error('Unable to preload CSS for ' + href))
    .mockResolvedValue(resolved);
  const second = vi.fn().mockResolvedValue(resolved);
  const styles = {};
  try {
    const A = recoverableLazy(first, fallback, styles);
    const B = recoverableLazy(second, fallback, styles);
    let view;
    await act(async () => {
      view = mount(A);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });
    expect(link.getAttribute('href')).toBe(location.origin + href + '?lha_css_retry=1');
    await act(async () => {
      mount(B);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });
    expect(second).not.toHaveBeenCalled();
    expect(link.href).toBe(location.origin + href + '?lha_css_retry=1');
    await act(async () => link.dispatchEvent(new Event('error')));
    view.unmount();
    await act(async () => window.dispatchEvent(new Event('online')));
    expect(link.href).toBe(location.origin + href + '?lha_css_retry=2');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15000);
    });
    expect(second).not.toHaveBeenCalled();
    await act(async () => window.dispatchEvent(new Event('online')));
    expect(link.href).toBe(location.origin + href + '?lha_css_retry=3');
    await act(async () => link.dispatchEvent(new Event('load')));
    expect(screen.getByText('restored')).toBeVisible();
    expect(first).toHaveBeenCalledOnce();
    expect(second).toHaveBeenCalledOnce();
    expect(styles.retry).toBeUndefined();
  } finally {
    link.remove();
  }
});
it.each(['https://example.invalid/Remote-deadbeef.css', '/assets/Missing-deadbeef.css'])(
  'does not create links from an untrusted or missing style path %s',
  async (path) => {
    const styles = {};
    const load = vi.fn().mockRejectedValue(new Error('Unable to preload CSS for ' + path));
    const Panel = recoverableLazy(load, fallback, styles);
    await act(async () => {
      mount(Panel);
    });
    expect(styles.retry).toBeUndefined();
    expect(screen.getByText('temporarily unavailable')).toBeVisible();
  },
);

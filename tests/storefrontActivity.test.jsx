import { StrictMode } from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CookieProvider, useCookies } from '../src/context/CookieContext';
import { CartProvider, useCart } from '../src/context/CartContext';
import { CompareProvider, useCompare } from '../src/context/CompareContext';
import { usePageTracking, useStorefrontView } from '../src/hooks/usePageTracking';
import { captureActivity, initAnalytics, revokeAnalyticsConsent } from '../src/utils/analytics';

vi.mock('../src/context/AuthContext', () => ({ useAuth: () => ({ user: null, loading: false }) }));
let counts, send;
beforeEach(() => {
  localStorage.clear();
  counts = [];
  send = vi.spyOn(globalThis, 'fetch').mockImplementation(async (path, options) => {
    expect(path).toBe('/api/storefront?action=activity');
    const body = JSON.parse(options.body);
    expect(Object.keys(body)).toEqual(['event']);
    expect(options).toMatchObject({ credentials: 'omit', referrerPolicy: 'no-referrer' });
    counts.push(body.event);
    return new Response(null, { status: 204 });
  });
});
afterEach(() => {
  cleanup();
  revokeAnalyticsConsent();
  send.mockRestore();
});

it('counts distinct rapid visits, ignores repeated renders and resets when consent is withdrawn', () => {
  let navigate, consent;
  function Probe() {
    usePageTracking();
    consent = useCookies();
    navigate = useNavigate();
    return null;
  }
  render(
    <StrictMode>
      <CookieProvider>
        <MemoryRouter>
          <Probe />
        </MemoryRouter>
      </CookieProvider>
    </StrictMode>,
  );
  expect(counts).toEqual([]);
  act(() => consent.save(true));
  act(() => navigate('/shop'));
  act(() => navigate('/events'));
  act(() => navigate('/events#section'));
  act(() => consent.save(false));
  act(() => navigate('/cart'));
  act(() => consent.save(true));
  expect(counts).toEqual(Array(4).fill('page_view'));
});

it('counts a product or checkout when it becomes available, once per visible identity', () => {
  const display = (identity) => (
    <StrictMode>
      <CookieProvider>
        <MemoryRouter>
          <Probe identity={identity} />
        </MemoryRouter>
      </CookieProvider>
    </StrictMode>
  );
  function Probe({ identity }) {
    usePageTracking();
    useStorefrontView('view_item', identity);
    useStorefrontView('begin_checkout', identity ? 'checkout' : null);
    return null;
  }
  localStorage.setItem('lha-cookie-consent', JSON.stringify({ analytics: true }));
  const ui = render(display(null));
  ui.rerender(display('first'));
  ui.rerender(display('second'));
  ui.rerender(display('second'));
  expect(counts).toEqual(['page_view', 'view_item', 'begin_checkout', 'view_item']);
});

it('counts rapid cart additions after the change and ignores stock limits and restored seats', () => {
  let bag;
  function Probe() {
    bag = useCart();
    return null;
  }
  render(
    <StrictMode>
      <CartProvider>
        <Probe />
      </CartProvider>
    </StrictMode>,
  );
  initAnalytics(true);
  const item = { key: 'product:x:red-X', id: 'x', type: 'product', quantity: 1, maxStock: 2 };
  const seat = {
    key: 'event:one',
    type: 'event',
    id: 'ev01',
    registrationId: 'LHA-EVR-0000055',
    quantity: 1,
  };
  act(() => {
    bag.addItem(item);
    bag.addItem(item);
    bag.addItem(item);
    bag.addItem(seat);
    bag.addItem({ ...seat, key: 'event:old-key' });
    bag.replaceItems([]);
  });
  expect(counts).toEqual(['add_to_cart', 'add_to_cart', 'add_to_cart']);
});

it('counts each successful comparison action including removal, and ignores a full or synchronized list', () => {
  let list;
  function Probe() {
    list = useCompare();
    return null;
  }
  render(
    <StrictMode>
      <CompareProvider>
        <Probe />
      </CompareProvider>
    </StrictMode>,
  );
  initAnalytics(true);
  act(() => {
    list.replace(['saved']);
    for (const id of ['a', 'b', 'c', 'full']) list.toggle(id);
    list.remove('missing');
    list.remove('a');
    list.toggle('b');
    list.clear();
    list.clear();
    list.replace(['cloud']);
  });
  expect(list.ids).toEqual(['cloud']);
  expect(counts).toEqual([
    ...Array(3).fill('comparison_add'),
    ...Array(3).fill('comparison_remove'),
  ]);
});

it('does not send a delayed change under a new grant or an unknown activity category', () => {
  expect(captureActivity('add_to_cart')).toBeUndefined();
  initAnalytics(true);
  const addition = captureActivity('add_to_cart');
  revokeAnalyticsConsent();
  initAnalytics(true);
  addition();
  expect(captureActivity('unknown')).toBeUndefined();
  expect(counts).toEqual([]);
});

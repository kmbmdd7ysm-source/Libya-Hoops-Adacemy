import { test, expect } from '@playwright/test';

function shopAccount(baseURL) {
  const uid = 'state-test-account';
  let state = { version: 1, cart: [], compare: [], recentlyViewed: [], wishlist: [] };
  let conflictCount = 0,
    heldWrite,
    waitForPair = false;
  const reads = new Map();
  const unavailable = new Set();
  async function connect(context, label) {
    await context.addInitScript(() => {
      localStorage.setItem('lha-language', 'en');
      localStorage.setItem('lha-cookie-consent', '{}');
    });
    await context.route('**/*', async (route) => {
      const request = route.request(),
        url = new URL(request.url());
      if (url.origin !== new URL(baseURL).origin) return route.abort();
      if (!url.pathname.startsWith('/api/')) return route.continue();
      if (url.pathname !== '/api/customer') return route.fulfill({ json: { configured: false } });
      const action = url.searchParams.get('action');
      if (action === 'session')
        return route.fulfill({
          json: { user: { id: uid, email: 'state@example.invalid', profile: {} } },
        });
      if (action !== 'state') return route.fulfill({ json: {} });
      if (request.headers()['x-lha-customer-id'] !== uid)
        return route.fulfill({ status: 401, json: { error: 'Account changed' } });
      if (request.method() === 'GET') {
        reads.set(label, (reads.get(label) || 0) + 1);
        if (unavailable.has(label))
          return route.fulfill({ status: 503, json: { error: 'Temporary outage' } });
        return route.fulfill({ json: state });
      }
      const data = request.postDataJSON();
      // Let both isolated browsers read the same revision before either write commits.
      if (waitForPair) {
        if (!heldWrite)
          await new Promise((resolve) => {
            heldWrite = resolve;
          });
        else {
          waitForPair = false;
          heldWrite();
        }
      }
      if (data.version !== state.version + 1) {
        conflictCount++;
        return route.fulfill({ status: 409, json: { error: 'Customer state changed' } });
      }
      state = data;
      return route.fulfill({ json: { version: state.version } });
    });
  }
  return {
    connect,
    reads,
    unavailable,
    pair: () => {
      waitForPair = true;
    },
    state: () => state,
    conflicts: () => conflictCount,
  };
}
test('two independent browsers preserve both favorites after a conflicting central revision', async ({
  browser,
  baseURL,
}) => {
  const store = shopAccount(baseURL);
  const clients = await Promise.all([
    browser.newContext({ baseURL }),
    browser.newContext({ baseURL }),
  ]);
  try {
    const pages = await Promise.all(
      clients.map(async (context, i) => {
        await store.connect(context, i);
        const page = await context.newPage();
        await page.goto('/shop/clothing?sort=name-asc');
        return page;
      }),
    );
    await expect.poll(() => store.reads.size).toBe(2);
    store.pair();
    await Promise.all(
      pages.map((page, i) => page.locator('.catalog-tile .wishlist-btn').nth(i).click()),
    );
    await expect.poll(() => store.state().wishlist.length).toBe(2);
    expect(store.conflicts()).toBe(1);
    for (const page of pages) {
      await page.reload();
      const hearts = page.locator('.catalog-tile .wishlist-btn');
      await expect(hearts.nth(0)).toHaveAttribute('aria-pressed', 'true');
      await expect(hearts.nth(1)).toHaveAttribute('aria-pressed', 'true');
    }
    expect(store.state().version).toBe(3);
  } finally {
    await Promise.all(clients.map((context) => context.close()));
  }
});
test('a favorite selected before the first successful account read survives reload', async ({
  context,
  page,
  baseURL,
}) => {
  const store = shopAccount(baseURL);
  store.unavailable.add('offline');
  await store.connect(context, 'offline');
  await page.goto('/shop/clothing?sort=name-asc');
  await expect.poll(() => store.reads.get('offline')).toBe(1);
  const heart = page.locator('.catalog-tile .wishlist-btn').first();
  await heart.click();
  await expect(heart).toHaveAttribute('aria-pressed', 'true');
  expect(store.state().wishlist).toHaveLength(0);
  store.unavailable.clear();
  await page.reload();
  await expect.poll(() => store.state().wishlist.length).toBe(1);
  await expect(heart).toHaveAttribute('aria-pressed', 'true');
  await expect
    .poll(() =>
      page.evaluate(
        () => Object.keys(localStorage).filter((k) => k.startsWith('lha-customer-edit-v1:')).length,
      ),
    )
    .toBe(0);
});
test('two tabs editing separate favorites converge without reloading either tab', async ({
  context,
  baseURL,
}) => {
  const store = shopAccount(baseURL);
  await store.connect(context, 'tabs');
  const pages = await Promise.all([context.newPage(), context.newPage()]);
  await Promise.all(pages.map((page) => page.goto('/shop/clothing?sort=name-asc')));
  await expect.poll(() => store.reads.get('tabs')).toBeGreaterThanOrEqual(2);
  await Promise.all(
    pages.map((page, i) => page.locator('.catalog-tile .wishlist-btn').nth(i).click()),
  );
  await expect.poll(() => store.state().wishlist.length).toBe(2);
  for (const page of pages) {
    await expect(page.locator('.catalog-tile .wishlist-btn').nth(0)).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.locator('.catalog-tile .wishlist-btn').nth(1)).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  }
});

test('a direct product visit waits for the account and preserves the guest variant', async ({
  context,
  page,
  baseURL,
}) => {
  const store = shopAccount(baseURL);
  store.state().recentlyViewed.push({ id: 'p015', viewedAt: '2026-01-01T00:00:00Z' });
  await store.connect(context, 'product');
  const guestChoiceKey = 'lha.catalog.recent.p014:guest';
  const previousGuestChoice = { color: 'black', size: 'L' };
  await page.addInitScript(({ key, choice }) => localStorage.setItem(key, JSON.stringify(choice)), {
    key: guestChoiceKey,
    choice: previousGuestChoice,
  });
  let releaseSession;
  const sessionReady = new Promise((resolve) => {
    releaseSession = resolve;
  });
  await page.route(/\/api\/customer\?action=session$/, async (route) => {
    await sessionReady;
    await route.fallback();
  });
  const readChoice = (key) => page.evaluate((k) => JSON.parse(localStorage.getItem(k)), key);
  try {
    await page.goto('/products/all-i-know-is-win-tee?color=white&size=XL', {
      waitUntil: 'domcontentloaded',
    });
    await expect(page.locator('.favorite-product')).toBeVisible();
    expect(await readChoice(guestChoiceKey)).toEqual(previousGuestChoice);
  } finally {
    releaseSession();
  }
  await expect
    .poll(() => store.state().recentlyViewed.map((entry) => entry.id))
    .toEqual(['p014', 'p015']);
  expect(await readChoice('lha.catalog.recent.p014:user:state-test-account')).toEqual({
    color: 'white',
    size: 'XL',
  });
  expect(await readChoice(guestChoiceKey)).toEqual(previousGuestChoice);
});

test('a temporary session outage defers product history until the connection returns', async ({
  context,
  page,
  baseURL,
}) => {
  const store = shopAccount(baseURL);
  await store.connect(context, 'reconnect');
  let unavailable = true;
  await page.route(/\/api\/customer\?action=session$/, (route) =>
    unavailable
      ? route.fulfill({ status: 503, json: { error: 'Temporary outage' } })
      : route.fallback(),
  );
  const failedSession = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/customer?action=session') && response.status() === 503,
  );
  await page.goto('/products/all-i-know-is-win-tee?color=white&size=XL');
  await failedSession;
  await expect(page.locator('.favorite-product')).toBeVisible();
  const guestChoice = () =>
    page.evaluate(() => localStorage.getItem('lha.catalog.recent.p014:guest'));
  expect(await guestChoice()).toBeNull();
  expect(store.state().recentlyViewed).toHaveLength(0);
  unavailable = false;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect.poll(() => store.state().recentlyViewed.map((item) => item.id)).toEqual(['p014']);
  expect(await guestChoice()).toBeNull();
});

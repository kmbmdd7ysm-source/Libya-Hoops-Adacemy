import { expect, test } from '@playwright/test';

async function setup(page, baseURL, lang, width, inventory = {}) {
  await page.setViewportSize({ width, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript((language) => {
    localStorage.setItem('lha-language', language);
    localStorage.setItem('lha-cookie-consent', '{}');
  }, lang);
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== new URL(baseURL).origin) return route.abort();
    if (url.pathname.startsWith('/api/'))
      return route.fulfill({
        json: url.pathname.endsWith('center-vision-inventory') ? inventory : { configured: false },
      });
    return route.continue();
  });
}
for (const lang of ['en', 'ar']) {
  for (const width of [320, 390, 768, 1440]) {
    test(`filtered collection and exact bag variant · ${lang} · ${width}`, async ({
      page,
      baseURL,
    }) => {
      await setup(page, baseURL, lang, width);
      await page.goto('/shop/clothing?color=white&size=XL&instock=1&sort=name-asc');
      const tiles = page.locator('.shop-main .catalog-tile');
      await expect(tiles.first()).toBeVisible();
      expect(await tiles.count()).toBeGreaterThan(2);
      expect(
        await tiles.evaluateAll((nodes) => nodes.every((n) => n.dataset.color === 'white')),
      ).toBe(true);
      await expect(page.locator('.shop-count')).toContainText(String(await tiles.count()));
      const card = tiles.nth(2);
      const link = card.locator('.product-card-name');
      await expect(link).toHaveAttribute('href', /color=white&size=XL/);
      await link.scrollIntoViewIfNeeded();
      await link.evaluate((el) =>
        el.addEventListener(
          'click',
          () => {
            sessionStorage.setItem('catalog-link-top', String(el.getBoundingClientRect().top));
          },
          { once: true },
        ),
      );
      await link.click();
      await expect(page.locator('.size-pill[aria-checked=true]')).toHaveText('XL');
      await page.locator('.size-head .link-btn').click();
      await expect(
        page.locator('.size-table tr[aria-current=true]').getByRole('rowheader'),
      ).toHaveText('XL');
      await page.keyboard.press('Escape');
      await page.goBack();
      await expect(page.locator('.shop-count')).toBeVisible();
      await expect
        .poll(() =>
          link.evaluate((el) =>
            Math.abs(
              el.getBoundingClientRect().top - Number(sessionStorage.getItem('catalog-link-top')),
            ),
          ),
        )
        .toBeLessThan(5);
      await expect(page).toHaveURL(/size=XL/);
      await link.click();
      await page.locator('.purchase-primary').click();
      await expect(page.locator('.cart-drawer')).toContainText('XL');
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      ).toBe(true);
    });
  }
}
test('mobile previews drafts, cancels by Back and preserves category when clearing', async ({
  page,
  baseURL,
}) => {
  await setup(page, baseURL, 'en', 390);
  await page.goto('/shop/clothing?sort=price-desc');
  const trigger = page.locator('.mobile-filter-pills button').first();
  await trigger.click();
  await page.locator('.filter-group-list button').filter({ hasText: 'Colour' }).click();
  await page.locator('.sheet-color-list').getByRole('button', { name: 'White' }).click();
  await page.locator('.sheet-back').click();
  await expect(page.locator('.filter-group-list')).toContainText('White');
  await page.goBack();
  await expect(page.locator('.filters-drawer')).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await expect(page).not.toHaveURL(/color=/);
  await trigger.click();
  await page.locator('.filter-group-list button').filter({ hasText: 'Colour' }).click();
  await page.locator('.sheet-color-list').getByRole('button', { name: 'White' }).click();
  const apply = page.locator('.filter-sheet-actions .btn-primary');
  const count = Number((await apply.innerText()).match(/\d+/)[0]);
  await apply.click();
  await expect(page.locator('.catalog-tile')).toHaveCount(count);
  await page.locator('.catalog-applied button').click();
  await expect(page).toHaveURL(/\/shop\/clothing\?sort=price-desc$/);
});

test('search facets, favorites and compare reopen the chosen variant', async ({
  page,
  baseURL,
}) => {
  await setup(page, baseURL, 'en', 1440);
  await page.goto('/search?q=tee');
  const filterToggle = page.locator('.search-filter-toggle');
  if (await filterToggle.isVisible()) await filterToggle.click();
  await page.locator('.search-facets').getByLabel('White', { exact: true }).check();
  const result = page.locator('.catalog-tile').first();
  await expect(result).toHaveAttribute('data-color', 'white');
  await result.locator('.product-card-name').click();
  await page.getByRole('radio', { name: 'XL', exact: true }).click();
  await page.locator('.favorite-product').click();
  await page.locator('.compare-product').click();
  await page.goBack();
  if (
    (await filterToggle.isVisible()) &&
    (await filterToggle.getAttribute('aria-expanded')) === 'false'
  )
    await filterToggle.click();
  await expect(page.locator('.search-facets').getByLabel('White', { exact: true })).toBeChecked();
  await page.goto('/favorites');
  await expect(page.locator('.product-card-name').first()).toHaveAttribute(
    'href',
    /color=white&size=XL/,
  );
  await page.goto('/compare');
  await expect(page.locator('.compare-table thead a').first()).toHaveAttribute(
    'href',
    /color=white&size=XL/,
  );
});

test('color preview stays in place and stock agrees with central inventory', async ({
  page,
  baseURL,
}) => {
  await setup(page, baseURL, 'en', 390, { authority: 'center-vision', variants: [] });
  await page.goto('/shop');
  const tile = page
    .locator('.catalog-tile')
    .filter({ has: page.locator('.tile-colors') })
    .first();
  const last = tile.locator('.tile-colors button[aria-pressed=false]').first();
  const original = await tile.locator('.product-card-name').getAttribute('href');
  await last.click();
  await expect(tile.locator('.product-card-name')).not.toHaveAttribute('href', original);
  await expect(page).toHaveURL(/\/shop$/);
  await page.goto('/shop?instock=1');
  await expect(page.locator('.shop-main .empty-state')).toBeVisible();
  await page.goto('/products/all-i-know-is-win-tee?color=white&size=XL');
  await expect(page.locator('.purchase-primary')).toBeDisabled();
});

test('upcoming product has neither a zero price nor a purchase action in comparison', async ({
  page,
  baseURL,
}) => {
  await setup(page, baseURL, 'en', 390);
  await page.goto('/shop');
  const tile = page.locator('.catalog-tile').filter({ hasText: 'Coming soon' }).first();
  await tile.locator('.compare-btn').click();
  await page.goto('/compare');
  const item = page.locator('.compare-table thead th').nth(1);
  await expect(item).toContainText('Coming soon');
  await expect(item.locator('.price')).toHaveCount(0);
  await expect(item.locator('.btn-primary')).toBeDisabled();
});

test('dinar price ranges use displayed prices, including rounded values', async ({
  page,
  baseURL,
}) => {
  await setup(page, baseURL, 'ar', 1440);
  await page.addInitScript(() => localStorage.setItem('lha-display-currency:guest', '"LYD"'));
  await page.goto('/shop/clothing');
  const max = page.locator('.price-range input').last();
  await max.fill('150');
  await expect(page).toHaveURL(/priceCurrency=LYD/);
  const prices = page.locator('.shop-main .price-now');
  await expect(prices.first()).toContainText('د.ل');
  for (const label of await prices.allTextContents())
    expect(Number(label.match(/\d+/)[0])).toBeLessThanOrEqual(150);
  await page.reload();
  await expect(max).toHaveValue('150');
  await expect(page.locator('.catalog-applied')).toContainText('150');
});

test('two-tone search, comparison differences and direct size guide links', async ({
  page,
  baseURL,
}) => {
  await setup(page, baseURL, 'en', 390);
  await page.goto('/search?q=white%20tee');
  const tile = page.locator('.catalog-tile');
  await expect(tile.first()).toHaveAttribute('data-color', 'white');
  await tile.first().locator('.compare-btn').click();
  await tile.nth(1).locator('.compare-btn').click();
  await page.goto('/compare');
  await page.locator('.compare-differences input').check();
  const rows = page.locator('.compare-table tbody tr');
  expect(await rows.count()).toBeGreaterThan(0);
  expect(
    await rows.evaluateAll((list) => list.every((row) => row.classList.contains('is-different'))),
  ).toBe(true);
  await page.goto('/size-guide?guide=shorts');
  await expect(page.locator('.size-guide-block')).toHaveCount(1);
  await expect(page.locator('.size-guide-block h2')).toHaveText('Shorts');
  await page.locator('.guide-picker select').selectOption('hoodies');
  await expect(page).toHaveURL(/guide=hoodies/);
});

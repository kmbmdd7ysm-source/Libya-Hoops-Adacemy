import { test, expect } from '@playwright/test';

const routes = [
  ['shop', '/shop', '/images/categories/clothing-hero-player.webp'],
  ['programs', '/programs', '/images/programs/shooting-lab.opt.webp'],
  ['training', '/online-training', '/images/training/full-body-strength.webp'],
  ['about', '/about', '/images/programs/elite-development.webp'],
  ['events', '/events', '/images/events/summer-camp.opt.webp'],
  ['coaches', '/coaches', '/images/programs/membership.opt.webp'],
  ['contact', '/contact', '/images/training/basketball-iq.webp'],
];

for (const locale of ['en', 'ar'])
  for (const width of [390, 1440]) {
    test(`editorial heroes and layouts ${locale} ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript((lang) => localStorage.setItem('lha-language', lang), locale);
      const failures = [];
      for (const [name, href, src] of routes) {
        await page.goto(href, { waitUntil: 'domcontentloaded' });
        const hero = page
          .locator('.page-hero--media, .academy-hero, .release-hero, .story-cover')
          .first();
        await expect(hero).toBeVisible();
        const img = hero.locator('img');
        expect(
          new URL(await img.evaluate((el) => el.src)).pathname.replace('.opt.webp', '.webp'),
        ).toBe(src.replace('.opt.webp', '.webp'));
        await expect.poll(() => img.evaluate((el) => el.naturalWidth)).toBeGreaterThan(0);
        await expect(hero.locator('h1')).toBeVisible();
        const o = await page.evaluate(() => ({
          vw: document.documentElement.clientWidth,
          sw: document.documentElement.scrollWidth,
          dir: document.documentElement.dir,
        }));
        if (o.sw > o.vw + 2 || o.dir !== (locale === 'ar' ? 'rtl' : 'ltr'))
          failures.push({ name, ...o });
      }
      expect(failures).toEqual([]);
    });
  }

test('shop mega menu stays available by keyboard and mouse, including category links', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  const cookieDialog = page.locator('.cookie-banner');
  await expect(cookieDialog).toBeVisible();
  await cookieDialog.locator('.cookie-buttons .btn-secondary').first().click();
  await expect(cookieDialog).toBeHidden();
  await expect(page.locator('.site-header')).toHaveAttribute('data-hydrated', 'true');
  const shop = page.locator('.desktop-nav a[href="/shop"]');
  await shop.focus();
  const mega = page.locator('#shop-mega-menu');
  await shop.press('ArrowDown');
  await expect(mega).toBeVisible();
  await expect(shop).toHaveAttribute('aria-expanded', 'true');
  await expect(mega.locator('a').first()).toBeFocused();
  await mega.locator('a[href="/shop/clothing/t-shirts"]').focus();
  await expect(mega).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(mega).toBeHidden();
});

test('no unverified events or fabricated coach profiles are promoted', async ({ page }) => {
  await page.goto('/events');
  await expect(page.locator('.release-status')).toHaveText('Coming soon');
  await expect(page.locator('.event-card')).toHaveCount(0);
  await page.goto('/coaches');
  await expect(page.locator('.release-hero h1')).toHaveText('Our coaches');
  await expect(page.locator('.coach-card')).toHaveCount(0);
  await page.goto('/about');
  await expect(page.locator('.story-practice').first()).toBeVisible();
  await expect(page.locator('.story-index a[href="/coaches"]')).toBeVisible();
});

test('first-time PWA activation never interrupts a visitor with an automatic reload', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const count = Number(sessionStorage.getItem('lha-boot-count') || 0);
    sessionStorage.setItem('lha-boot-count', String(count + 1));
  });
  await page.goto('/');
  await expect(page.locator('.site-header')).toHaveAttribute('data-hydrated', 'true');
  await page.waitForTimeout(1400);
  expect(await page.evaluate(() => sessionStorage.getItem('lha-boot-count'))).toBe('1');
});

for (const lang of ['ar', 'en']) {
  test(
    'story, size tables and training enquiries keep their context · ' + lang,
    async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 844 });
      await page.addInitScript((value) => {
        localStorage.setItem('lha-language', value);
        localStorage.setItem('lha-cookie-consent', '{}');
      }, lang);
      await page.goto('/about');
      await expect(page.locator('.story-cover h1')).toContainText(
        lang === 'ar' ? 'من ليبيا' : 'from Libya',
      );
      await page.locator('.story-practice a').click();
      await expect(page).toHaveURL(/\/online-training$/);
      await page.goto('/online-training/vert-code-elite');
      await page.locator('.training-contact-link').click();
      await expect(page.locator('.contact-form select').first()).toHaveValue('program');
      await expect(page.locator('.contact-form select').nth(1)).toHaveValue(
        'online/vert-code-elite',
      );
      await page.goto('/size-guide');
      const picker = page.locator('.guide-picker select');
      await expect(page.locator('.size-guide-block')).toHaveCount(1);
      await picker.selectOption('shorts');
      await picker.selectOption('all');
      await expect(page.locator('.size-guide-block').nth(1)).toBeVisible();
      await page.goBack();
      await expect(picker).toHaveValue('shorts');
      await expect(page.locator('.size-guide-block')).toHaveCount(1);
      await page.goto('/faq#faq-sizing');
      await page.locator('#faq-sizing button').click();
      await page.locator('#faq-sizing a[href="/size-guide"]').click();
      await expect(picker).toBeVisible();
    },
  );
}

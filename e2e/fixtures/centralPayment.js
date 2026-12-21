// Quotes are independent of merchant configuration. Fixtures must visit the
// actual read path even when the exercise is navigation only.
export async function trainingPrices(context) {
  await context.route('**/api/commerce-settings?view=training-offers', (route) =>
    route.fulfill({
      json: {
        offers: [
          {
            publicId: 'LHA-ONLINE-OT10',
            currency: 'USD',
            price: 25,
            tiers: { monthly: 25, annual: 280 },
          },
          {
            publicId: 'LHA-ONLINE-OT12',
            currency: 'USD',
            price: 15,
            tiers: { 'one-month': 15, 'three-months': 40, 'six-months': 65 },
          },
        ],
      },
    }),
  );
}

// Exercise a configured storefront locally without opening a merchant session.
export async function configuredPayment(page, enabled = true) {
  await page.route('**/api/geo', (route) => route.fulfill({ json: { country: 'LY' } }));
  await page.addInitScript(() => {
    if (!localStorage.getItem('lha-display-currency:guest'))
      localStorage.setItem('lha-display-currency:guest', '"USD"');
  });
  await page.route('**/api/commerce-settings*', (route) => {
    const view = new URL(route.request().url()).searchParams.get('view');
    if (view === 'payment-methods')
      return route.fulfill({ json: { methods: enabled ? ['libyan_card'] : [] } });
    if (view === 'training-offers')
      return route.fulfill({
        json: {
          offers: [
            {
              publicId: 'LHA-ONLINE-OT12',
              currency: 'USD',
              price: 15,
              tiers: { 'one-month': 15, 'three-months': 40, 'six-months': 65 },
            },
          ],
        },
      });
    return route.fulfill({ json: { ok: true, usdToLydRate: 9 } });
  });
}

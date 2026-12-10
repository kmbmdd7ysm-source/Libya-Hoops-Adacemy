// Exercise a configured storefront locally without opening a merchant session.
export async function configuredPayment(page) {
  await page.route('**/api/commerce-settings*', route => {
    const view = new URL(route.request().url()).searchParams.get('view');
    if (view === 'payment-methods') return route.fulfill({json:{methods:['libyan_card']}});
    if (view === 'training-offers') return route.fulfill({json:{offers:[{
      publicId:'LHA-ONLINE-OT12',currency:'USD',price:15,tiers:{'one-month':15,'three-months':40,'six-months':65},
    }]}});
    return route.fulfill({json:{ok:true,usdToLydRate:9}});
  });
}

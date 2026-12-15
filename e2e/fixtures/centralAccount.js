export async function centralAccount(
  page,
  baseURL,
  { verified = true, orders = [], email = 'fixture@example.invalid' } = {},
) {
  const origin = new URL(baseURL).origin;
  const user = {
    id: 'central-fixture',
    email,
    emailVerifiedAt: '2026-12-01T00:00:00Z',
    profile: {},
  };
  let signedIn = verified;
  let checkoutReturn = false;
  let addresses = [];
  let state = { cart: [], compare: [], wishlist: [], recentlyViewed: [], version: 0 };
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (!url.pathname.startsWith('/api/')) return route.fallback();
    const action = url.searchParams.get('action');
    const body = route.request().method() === 'POST' ? route.request().postDataJSON() : undefined;
    if (url.pathname === '/api/center-vision-order-lookup') {
      const order = orders.find(
        (row) => row.publicId === body?.orderNumber && body?.email === user.email,
      );
      return route.fulfill({ status: order ? 200 : 404, json: { order } });
    }
    if (url.pathname !== '/api/customer') return route.fallback();
    if (action === 'register') {
      checkoutReturn = body?.returnTo === '/checkout';
      return route.fulfill({ json: { accepted: true } });
    }
    if (action === 'redeem') {
      signedIn = true;
      return route.fulfill({ json: { user } });
    }
    if (action === 'login' && body?.email === user.email && user.emailVerifiedAt) {
      signedIn = true;
      return route.fulfill({ json: { user } });
    }
    if (action === 'session') return route.fulfill({ json: { user: signedIn ? user : null } });
    if (!signedIn) return route.fulfill({ status: 401, json: { error: 'Session required' } });
    if (['delete-account', 'logout', 'logout-all'].includes(action)) {
      signedIn = false;
      return route.fulfill({ json: action === 'delete-account' ? { deleted: true } : {} });
    }
    if (action === 'profile' && body) Object.assign(user.profile, body);
    if (action === 'addresses' && body?.op === 'save') {
      const saved = {
        ...body.value,
        id: body.id,
        updated_at: new Date().toISOString(),
        is_default: body.value.is_default || addresses.length === 0,
      };
      addresses = [
        ...addresses
          .filter((row) => row.id !== body.id)
          .map((row) => (saved.is_default ? { ...row, is_default: false } : row)),
        saved,
      ];
      return route.fulfill({ json: saved });
    }
    if (action === 'addresses' && body?.op === 'default')
      addresses = addresses.map((row) => ({ ...row, is_default: row.id === body.id }));
    if (action === 'addresses' && body?.op === 'delete')
      addresses = addresses.filter((row) => row.id !== body.id);
    if (action === 'state' && body) state = body;
    return route.fulfill({
      json:
        action === 'addresses'
          ? addresses
          : action === 'orders'
            ? orders
            : action === 'state'
              ? state
              : user.profile,
    });
  });
  return {
    signOut: () => {
      signedIn = false;
    },
    confirmFromEmail: async () => {
      if (!checkoutReturn) throw new Error('Signup did not carry the checkout destination');
      await page.goto('/account?returnTo=%2Fcheckout#account_action=' + 'a'.repeat(43));
    },
  };
}

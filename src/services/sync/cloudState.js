import { customerRequest } from '../customer';

const send = (action, userId, body = undefined, signal = undefined) =>
  userId
    ? customerRequest(action, { userId, body, ...(signal ? { signal } : {}) })
    : Promise.resolve(null);
export const fetchCloudState = (userId, signal = undefined) =>
  send('state', userId, undefined, signal);
export const fetchProfile = (userId, signal = undefined) =>
  send('profile', userId, undefined, signal);
export const fetchCommercePreferences = fetchProfile;
export function upsertCloudState(userId, state, signal = undefined) {
  return send(
    'state',
    userId,
    {
      cart: state.cart || [],
      wishlist: state.wishlist || [],
      compare: state.compare || [],
      recentlyViewed: state.recentlyViewed || [],
      ...(state.purchaseReceipts ? { purchaseReceipts: state.purchaseReceipts } : {}),
      ...(state.cartEditReceipts ? { cartEditReceipts: state.cartEditReceipts } : {}),
      version: Number(state.version || 1),
    },
    signal,
  );
}
export function upsertProfile(userId, profile, signal = undefined) {
  const fields = {
    first_name: profile.firstName ?? profile.first_name,
    last_name: profile.lastName ?? profile.last_name,
    display_name: profile.displayName ?? profile.display_name,
    avatar_url:
      Object.hasOwn(profile, 'avatarUrl') || Object.hasOwn(profile, 'avatar_url')
        ? profile.avatarUrl || profile.avatar_url || null
        : undefined,
    phone: profile.phone,
    preferred_language: profile.preferredLanguage ?? profile.preferred_language,
    preferred_currency: profile.preferredCurrency ?? profile.preferred_currency,
    preferred_country: profile.preferredCountry ?? profile.preferred_country,
    preferred_size: profile.preferredSize ?? profile.preferred_size,
    preferred_colors: profile.preferredColors ?? profile.preferred_colors,
    preferred_categories: profile.preferredCategories ?? profile.preferred_categories,
    marketing_consent: profile.marketingConsent ?? profile.marketing_consent,
    marketing_version: profile.marketing_version,
  };
  return send(
    'profile',
    userId,
    Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined)),
    signal,
  );
}
export function updateCommercePreferences(userId, preferences, signal = undefined) {
  return upsertProfile(
    userId,
    {
      preferredCurrency: preferences.preferredCurrency,
      preferredCountry: preferences.preferredCountry,
    },
    signal,
  );
}

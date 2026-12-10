import { customerRequest } from '../customer';

const send = (action,userId,body = undefined) => userId ? customerRequest(action,{userId,body}) : Promise.resolve(null);
export const fetchCloudState = userId => send('state',userId);
export const fetchProfile = userId => send('profile',userId);
export const fetchCommercePreferences = fetchProfile;
export function upsertCloudState(userId,state) {
  return send('state',userId,{ cart:state.cart || [], wishlist:state.wishlist || [], compare:state.compare || [],
    recentlyViewed:state.recentlyViewed || [], version:Number(state.version || 1) });
}
export function upsertProfile(userId,profile) {
  const fields = {
    first_name:profile.firstName ?? profile.first_name, last_name:profile.lastName ?? profile.last_name,
    display_name:profile.displayName ?? profile.display_name, avatar_url: Object.hasOwn(profile,'avatarUrl') || Object.hasOwn(profile,'avatar_url') ? (profile.avatarUrl || profile.avatar_url || null) : undefined,
    phone:profile.phone, preferred_language:profile.preferredLanguage ?? profile.preferred_language,
    preferred_currency:profile.preferredCurrency ?? profile.preferred_currency, preferred_country:profile.preferredCountry ?? profile.preferred_country,
    preferred_size:profile.preferredSize ?? profile.preferred_size, preferred_colors:profile.preferredColors ?? profile.preferred_colors,
    preferred_categories:profile.preferredCategories ?? profile.preferred_categories, marketing_consent:profile.marketingConsent ?? profile.marketing_consent,
  };
  return send('profile',userId,Object.fromEntries(Object.entries(fields).filter(([,value])=>value!==undefined)));
}
export function updateCommercePreferences(userId,preferences) {
  return upsertProfile(userId,{preferredCurrency:preferences.preferredCurrency,preferredCountry:preferences.preferredCountry});
}

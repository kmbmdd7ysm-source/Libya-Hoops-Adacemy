import { storefrontEvents } from '../services/storefrontEvents';
let allowed = false;
const seen = new Map();
export function initAnalytics(consent) { allowed = consent === true; }
export function revokeAnalyticsConsent() { allowed = false; seen.clear(); }
export function trackEvent(name) {
  if (!allowed || !storefrontEvents.has(name)) return;
  const now = Date.now();
  if (now - (seen.get(name) ?? -Infinity) < 350) return;
  seen.set(name,now);
  void fetch('/api/storefront?action=activity',{ method:'POST',credentials:'omit',referrerPolicy:'no-referrer',
    headers:{'Content-Type':'application/json'},body:JSON.stringify({event:name}),keepalive:true,redirect:'error' }).catch(()=>{});
}
export function trackPage() { trackEvent('page_view'); }

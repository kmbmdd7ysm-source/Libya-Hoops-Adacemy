import { storefrontEvents } from '../services/storefrontEvents';

let consentSession;
const seen = new Map();

export function initAnalytics(consent) {
  if (consent === true) consentSession ??= {};
  else revokeAnalyticsConsent();
}

export function revokeAnalyticsConsent() {
  consentSession = undefined;
  seen.clear();
}

// A queued cart change can finish after consent was withdrawn or granted again.
export function captureActivity(name) {
  if (!consentSession || !storefrontEvents.has(name)) return;
  const session = consentSession;
  return () => {
    if (consentSession !== session) return;
    void fetch('/api/storefront?action=activity', {
      method: 'POST',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ event: name }),
      keepalive: true,
      redirect: 'error',
    }).catch(() => {});
  };
}

/**
 * Legacy callers may pass a second argument. Never collect its contents.
 * @overload
 * @param {string} name
 * @param {Record<string, unknown>} [ignoredMetadata]
 * @returns {void}
 */
export function trackEvent(name) {
  const send = captureActivity(name);
  if (!send) return;
  const now = Date.now();
  if (now - (seen.get(name) ?? -Infinity) < 350) return;
  seen.set(name, now);
  send();
}

export function trackPage() {
  captureActivity('page_view')?.();
}

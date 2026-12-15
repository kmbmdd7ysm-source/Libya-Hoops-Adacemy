import { storefrontEvents } from '../services/storefrontEvents';

let consentSession;
const seen = new Map();

export function initAnalytics(consent, isCurrent = undefined) {
  if (consent === true) {
    if (!consentSession || consentSession.isCurrent !== isCurrent) consentSession = { isCurrent };
  } else revokeAnalyticsConsent();
}

export function revokeAnalyticsConsent() {
  consentSession = undefined;
  seen.clear();
}

// Each explicit action can report once, only under its original consent.
export function captureActivity(name) {
  if (!consentSession || !storefrontEvents.has(name)) return;
  const session = consentSession;
  let sent = false;
  return () => {
    if (sent || consentSession !== session) return;
    if (session.isCurrent && !session.isCurrent()) {
      revokeAnalyticsConsent();
      return;
    }
    sent = true;
    try {
      void fetch('/api/storefront?action=activity', {
        method: 'POST',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ event: name }),
        keepalive: true,
        redirect: 'error',
      }).catch(() => {});
    } catch {
      // A blocked transport must never interrupt the underlying operation.
    }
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

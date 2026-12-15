import { useEffect, useLayoutEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { useCookies } from '../context/CookieContext';
import { captureActivity, initAnalytics } from '../utils/analytics';

export function useStorefrontView(name, identity) {
  const { analyticsAllowed } = useCookies();
  const previous = useRef(null);
  useEffect(() => {
    if (!analyticsAllowed || identity == null) {
      previous.current = null;
      return;
    }
    if (previous.current !== identity) {
      previous.current = identity;
      captureActivity(name)?.();
    }
  }, [analyticsAllowed, identity, name]);
}

export function usePageTracking() {
  const { pathname, search } = useLocation();
  const { analyticsAllowed, consentIsCurrent } = useCookies();
  useLayoutEffect(
    () => initAnalytics(analyticsAllowed, consentIsCurrent),
    [analyticsAllowed, consentIsCurrent],
  );
  useStorefrontView('page_view', pathname + search);
}

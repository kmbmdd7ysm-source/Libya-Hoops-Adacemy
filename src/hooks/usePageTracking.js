import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { useCookies } from '../context/CookieContext';
import { initAnalytics, trackPage } from '../utils/analytics';

let lastTrackedPath = '';
export function usePageTracking() {
  const { pathname, search } = useLocation();
  const { analyticsAllowed } = useCookies();
  useEffect(() => {
    initAnalytics(analyticsAllowed);
    const fullPath = pathname + search;
    if (analyticsAllowed && lastTrackedPath !== fullPath) {
      trackPage();
      lastTrackedPath = fullPath;
    }
  }, [pathname, search, analyticsAllowed]);
}

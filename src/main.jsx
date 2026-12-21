import { StrictMode } from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';
import Academy from './Academy';
import { registerPwa } from './utils/registerPwa';
import './styles/global.css';
import './styles/premium.css';
import './styles/account-sync.css';
import './styles/design-system.css';
import './styles/responsive-system.css';
import './styles/home-experience.css';
import './styles/training-and-gear.css';
import './styles/site-refinement.css';
import './styles/editorial-stage7.css';
import './styles/customer-stage8.css';
import './styles/final-editorial-system.css';
import './styles/interface-foundation.css';
import './styles/selected-storefront.css';
import './styles/shared-tools.css';
import './styles/academy-training.css';
import './styles/catalog.css';
import './styles/services.css';

const application = (
  <StrictMode>
    <HelmetProvider>
      <BrowserRouter>
        <Academy />
      </BrowserRouter>
    </HelmetProvider>
  </StrictMode>
);

// The application module loaded, so a future navigation may recover again.
try {
  sessionStorage.removeItem('lha-entry-recovery');
} catch {
  // The entry guard never retries when storage is unavailable.
}
const root = document.getElementById('root');
const sheet = /** @type {HTMLLinkElement | null} */ (document.getElementById('home-sheet'));
// Non-home static pages use Vite's normal blocking stylesheet, without
// home-start.js. By the time this module executes that request has settled.
// Recover its exact same-origin build asset once and on reconnect, never
// replace the document or a form while waiting for network access.
// An untouched first-visit template means the optional starter never ran.
// In that case nobody is handling a simultaneous loss of the home sheet.
if (!sheet || document.getElementById('home-first-visit')) {
  const link =
    sheet ??
    /** @type {HTMLLinkElement | null} */ (
      document.querySelector('link[rel="stylesheet"][href^="/assets/index-"]')
    );
  if (link && /^\/assets\/index-[\w-]+\.css$/.test(link.getAttribute('href'))) {
    const target = new URL(link.href);
    if (target.origin === location.origin) {
      let attempt = 0;
      let pending = false;
      const finish = () => {
        pending = false;
        window.removeEventListener('load', retry);
        window.removeEventListener('online', retry);
        link.removeEventListener('error', failed);
        link.removeEventListener('load', finish);
      };
      const failed = () => {
        pending = false;
      };
      function retry() {
        if (pending || !navigator.onLine) return;
        try {
          if (link.sheet?.cssRules.length) return finish();
        } catch {
          // A rejected stylesheet can be present but unreadable.
        }
        pending = true;
        target.searchParams.set('lha_css_retry', String(++attempt));
        link.href = target.href;
      }
      link.addEventListener('load', finish, { once: true });
      link.addEventListener('error', failed);
      window.addEventListener('online', retry);
      // A print-media stylesheet can still be in flight when React starts.
      if (sheet && document.readyState !== 'complete')
        window.addEventListener('load', retry, { once: true });
      else retry();
    }
  }
}
// Ordinary navigation, saved state and a missing home initializer all use
// the regular client render. Never hydrate leftover or unrelated markup.
if (root.hasAttribute('data-home-start')) {
  root.removeAttribute('data-home-start');
  root.setAttribute('data-home-hydrating', '');
  hydrateRoot(root, application);
} else {
  if (sheet) {
    sheet.media = 'all';
    document.getElementById('home-first-visit')?.remove();
    const complete = () => document.getElementById('home-first')?.remove();
    sheet.addEventListener('load', complete, { once: true });
    try {
      if (sheet.sheet?.cssRules.length) complete();
    } catch {
      // Keep the first-view rules on a failed or blocked stylesheet.
    }
  }
  createRoot(root).render(application);
}

if (typeof window !== 'undefined') {
  let backgroundStarted = false;
  let backgroundTimer;
  const startBackgroundTasks = () => {
    if (backgroundStarted) return;
    backgroundStarted = true;
    clearTimeout(backgroundTimer);
    window.removeEventListener('pointerdown', startBackgroundTasks);
    window.removeEventListener('keydown', startBackgroundTasks);
    registerPwa();
    import('./services/formspree')
      .then(({ retryPendingFormspree }) => retryPendingFormspree())
      .catch(() => {});
  };

  // Service-worker installation downloads the offline shell. Keep it out of the
  // mobile critical path, then start it on real use or after the page has been
  // comfortably interactive.
  window.addEventListener('pointerdown', startBackgroundTasks, { once: true, passive: true });
  window.addEventListener('keydown', startBackgroundTasks, { once: true });
  backgroundTimer = window.setTimeout(startBackgroundTasks, 20000);
  window.addEventListener('online', () => {
    if (backgroundStarted) registerPwa();
    import('./services/formspree')
      .then(({ retryPendingFormspree }) => retryPendingFormspree())
      .catch(() => {});
  });
}

import './styles/checkout.css';

import './styles/account-services.css';

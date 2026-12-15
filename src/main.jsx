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

const application = (
  <StrictMode>
    <HelmetProvider>
      <BrowserRouter>
        <Academy />
      </BrowserRouter>
    </HelmetProvider>
  </StrictMode>
);

const root = document.getElementById('root');
const sheet = /** @type {HTMLLinkElement | null} */ (document.getElementById('home-sheet'));
// Ordinary navigation, saved state and a missing home initializer all use
// the regular client render. Never hydrate leftover or unrelated markup.
if (root.hasAttribute('data-home-start')) {
  root.removeAttribute('data-home-start');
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

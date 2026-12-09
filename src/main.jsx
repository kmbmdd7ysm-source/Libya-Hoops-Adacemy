import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';
import { LanguageProvider } from './context/LanguageContext';
import { CookieProvider } from './context/CookieContext';
import { CartProvider } from './context/CartContext';
import { CompareProvider } from './context/CompareContext';
import { AuthProvider } from './context/AuthContext';
import { UserDataProvider } from './context/UserDataContext';
import { CommerceProvider } from './context/CommerceContext';
import App from './App';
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

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <HelmetProvider>
      <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <LanguageProvider>
          <CookieProvider>
            <AuthProvider>
              <CommerceProvider>
                <CompareProvider>
                  <CartProvider>
                    <UserDataProvider>
                      <App />
                    </UserDataProvider>
                  </CartProvider>
                </CompareProvider>
              </CommerceProvider>
            </AuthProvider>
          </CookieProvider>
        </LanguageProvider>
      </BrowserRouter>
    </HelmetProvider>
  </StrictMode>,
);

if (typeof window !== 'undefined') {
  let backgroundStarted = false;
  let backgroundTimer;
  const startBackgroundTasks = () => {
    if (backgroundStarted) return;
    backgroundStarted = true;
    clearTimeout(backgroundTimer);
    window.removeEventListener('pointerdown', startBackgroundTasks);
    window.removeEventListener('keydown', startBackgroundTasks);
    Promise.all([import('./utils/registerPwa'), import('./services/formspree')])
      .then(([pwa, formspree]) => {
        pwa.registerPwa();
        return formspree.retryPendingFormspree();
      })
      .catch(() => {});
  };

  // Service-worker installation downloads the offline shell. Keep it out of the
  // mobile critical path, then start it on real use or after the page has been
  // comfortably interactive.
  window.addEventListener('pointerdown', startBackgroundTasks, { once: true, passive: true });
  window.addEventListener('keydown', startBackgroundTasks, { once: true });
  backgroundTimer = window.setTimeout(startBackgroundTasks, 20000);
  window.addEventListener('online', () => {
    import('./services/formspree')
      .then(({ retryPendingFormspree }) => retryPendingFormspree())
      .catch(() => {});
  });
}

import './styles/checkout.css';

import './styles/account-services.css';

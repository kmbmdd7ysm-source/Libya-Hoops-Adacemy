import { Suspense } from 'react';
import Home from './pages/HomePage';
import { Navigate, Routes, Route, useLocation } from 'react-router-dom';
import Header from './components/layout/Header';
import DeferredFooter from './components/layout/DeferredFooter';
import CookieBanner from './components/layout/CookieBanner';
import DeferredCartDrawer from './components/layout/DeferredCartDrawer';
import ScrollToTop from './components/layout/ScrollToTop';
import ViewportGuard from './components/layout/ViewportGuard';
import LoadingScreen from './components/common/LoadingScreen';
import { usePageTracking } from './hooks/usePageTracking';
import RouteExperience from './components/experience/RouteExperience';
import PwaPrompt from './components/pwa/PwaPrompt';
import Offline from './pages/OfflinePage';
import { recoverableLazy } from './utils/recoverableLazy';

const lazy = (load) => recoverableLazy(load, Offline);
// These four lazy pages share ReleaseHero's single stylesheet.
const heroStyles = {};
const heroPage = (load) => recoverableLazy(load, Offline, heroStyles);
const About = lazy(() => import('./pages/AboutPage'));
const Shop = heroPage(() => import('./pages/ShopPage'));
const Product = lazy(() => import('./pages/ProductPage'));
const Cart = lazy(() => import('./pages/CartPage'));
const Checkout = lazy(() => import('./pages/CheckoutPage'));
const CheckoutStatus = lazy(() => import('./pages/CheckoutStatusPage'));
const Programs = heroPage(() => import('./pages/ProgramsPage'));
const ProgramDetail = lazy(() => import('./pages/ProgramDetailPage'));
const Events = heroPage(() => import('./pages/EventsPage'));
const EventDetail = lazy(() => import('./pages/EventDetailPage'));
const OnlineTraining = lazy(() => import('./pages/OnlineTrainingPage'));
const TrainingDetail = lazy(() => import('./pages/TrainingDetailPage'));
const Coaches = heroPage(() => import('./pages/CoachesPage'));
const CoachProfile = lazy(() => import('./pages/CoachProfilePage'));
const Contact = lazy(() => import('./pages/ContactPage'));
const Faq = lazy(() => import('./pages/FaqPage'));
const SizeGuide = lazy(() => import('./pages/SizeGuidePage'));
const Search = lazy(() => import('./pages/SearchPage'));
const OrderTracking = lazy(() => import('./pages/OrderTrackingPage'));
const OrderDetail = lazy(() => import('./pages/OrderDetailPage'));
const Legal = lazy(() => import('./pages/LegalPage'));
const NotFound = lazy(() => import('./pages/NotFoundPage'));
const Compare = lazy(() => import('./pages/ComparePage'));
const Favorites = lazy(() => import('./pages/FavoritesPage'));
const Account = lazy(() => import('./pages/AccountPage'));
const Help = lazy(() => import('./pages/HelpPage'));

function RouteLoader({ children }) {
  // Home is already in the initial bundle. Hydrate it with the header so
  // early consent, currency or session updates cannot replace the hero.
  // Deferred home content owns its own boundary after the first render.
  const { pathname } = useLocation();
  if (pathname === '/') return children;
  return <Suspense fallback={<LoadingScreen />}>{children}</Suspense>;
}

export default function App() {
  usePageTracking();
  return (
    <>
      <ViewportGuard />
      <ScrollToTop />
      <Header />
      <main id="main-content">
        <RouteExperience>
          <RouteLoader>
            <Routes>
              <Route path="/" element={<Home />} />
              <Route path="/about" element={<About />} />
              <Route path="/shop" element={<Shop />} />
              <Route path="/shop/:category" element={<Shop />} />
              <Route path="/shop/:category/:subcategory" element={<Shop />} />
              <Route path="/products/:slug" element={<Product />} />
              <Route path="/cart" element={<Cart />} />
              <Route path="/checkout" element={<Checkout />} />
              <Route path="/checkout/success" element={<CheckoutStatus status="success" />} />
              <Route path="/checkout/cancelled" element={<CheckoutStatus status="cancelled" />} />
              <Route path="/programs" element={<Programs />} />
              <Route path="/programs/:slug" element={<ProgramDetail />} />
              <Route path="/events" element={<Events />} />
              <Route path="/events/:slug" element={<EventDetail />} />
              <Route path="/online-training" element={<OnlineTraining />} />
              <Route path="/online-training/:slug" element={<TrainingDetail />} />
              <Route path="/coaches" element={<Coaches />} />
              <Route path="/coaches/:slug" element={<CoachProfile />} />
              <Route path="/contact" element={<Contact />} />
              <Route path="/faq" element={<Faq />} />
              <Route path="/help" element={<Help />} />
              <Route path="/size-guide" element={<SizeGuide />} />
              <Route path="/search" element={<Search />} />
              <Route path="/order-tracking" element={<OrderTracking />} />
              <Route path="/order-tracking/:orderNumber" element={<OrderDetail />} />
              <Route path="/compare" element={<Compare />} />
              <Route path="/favorites" element={<Favorites />} />
              <Route path="/account" element={<Account />} />
              <Route path="/orders" element={<Navigate to="/account?section=orders" replace />} />
              <Route path="/offline" element={<Offline />} />
              <Route path="/privacy-policy" element={<Legal docKey="privacy-policy" />} />
              <Route path="/terms" element={<Legal docKey="terms" />} />
              <Route path="/cookies" element={<Legal docKey="cookies" />} />
              <Route path="/shipping-returns" element={<Legal docKey="shipping-returns" />} />
              <Route path="/refund-policy" element={<Legal docKey="refund-policy" />} />
              <Route path="*" element={<NotFound />} />
            </Routes>
          </RouteLoader>
        </RouteExperience>
      </main>
      <DeferredFooter />
      <DeferredCartDrawer />
      <CookieBanner />
      <PwaPrompt />
    </>
  );
}

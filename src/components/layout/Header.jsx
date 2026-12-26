import { recoverableLazy as lazy } from '../../utils/recoverableLazy';
import { memo, Suspense, useEffect, useRef, useState } from 'react';
import { NavLink, Link, useLocation, useNavigate } from 'react-router-dom';
import { SITE } from '../../config';
import { useLanguage } from '../../context/LanguageContext';
import { useCart } from '../../context/CartContext';
import { useCompare } from '../../context/CompareContext';
import { useAuth } from '../../context/AuthContext';
import { useWishlist } from '../../hooks/useWishlist';
import { trackEvent } from '../../utils/analytics';
import { mainNav, desktopNav, megaMenu } from '../../data/navigation';
import AnnouncementBar from './AnnouncementBar';
import CurrencySelector from '../common/CurrencySelector';

import Icon from '../icons/Icon';
import { useDialogFocus } from '../../hooks/useDialogFocus';

const SearchOverlay = lazy(() => import('./SearchOverlay'));

export default function Header() {
  const { count, openDrawer } = useCart();
  const compare = useCompare();
  const wishlist = useWishlist();
  const auth = useAuth();
  return (
    <HeaderView
      count={count}
      openDrawer={openDrawer}
      compareCount={compare.count}
      wishlistCount={wishlist.ids.length}
      user={auth.user}
      signOut={auth.user ? auth.signOut : null}
      refresh={auth.refresh}
    />
  );
}

// Hydration, account checks and background sync all update the contexts.
// Render the navigation again only when a displayed value or action changes.
const HeaderView = memo(function HeaderView({
  count,
  openDrawer,
  compareCount,
  wishlistCount,
  user,
  signOut,
  refresh,
}) {
  const { t, pick, lang, setLang } = useLanguage();
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  // Avoid hydrating the off-screen navigation on every route. Keep the
  // shell and its focus target stable, and retain links through close animations.
  const [mobileMounted, setMobileMounted] = useState(false);
  const [mobileShopOpen, setMobileShopOpen] = useState(false);
  const [megaOpen, setMegaOpen] = useState(false);
  // The desktop menu is hidden on initial visits. Keep its aria-controls target
  // mounted and create the links on the first hover or keyboard request.
  const [megaMounted, setMegaMounted] = useState(false);
  const showMega = () => {
    setMegaMounted(true);
    setMegaOpen(true);
  };
  const [scrolled, setScrolled] = useState(false);
  const headerRef = useRef(null);
  // home-start observes this marker after commit. No React view depends on it.
  useEffect(() => {
    headerRef.current?.setAttribute('data-hydrated', 'true');
  }, []);
  const navigate = useNavigate();
  const searchOpen = Boolean(location.state?.lhaSearchOverlay);
  const searchButton = useRef(null);
  const menuButton = useRef(null),
    menuPanel = useRef(null),
    megaTimer = useRef(null);

  // A client-side hydration pass is not a route change. Closing every
  // overlay on initial mount can erase a keyboard user's first focus action.
  const navigationKey = location.pathname + location.search + ':' + lang;
  const priorNavigation = useRef(navigationKey);
  useEffect(() => {
    if (priorNavigation.current === navigationKey) return;
    clearTimeout(megaTimer.current);
    priorNavigation.current = navigationKey;
    setMobileOpen(false);
    setMegaOpen(false);
    setMobileShopOpen(false);
  }, [navigationKey]);
  useEffect(() => {
    let compact = false;
    let previous;
    const onScroll = () => {
      const top = Math.max(0, window.scrollY);
      const next = top > 8;
      if (next === compact) {
        previous = undefined;
        return;
      }
      // Scroll anchoring can move the viewport by exactly the header's height
      // change. Don't treat that correction as a scroll back across the threshold.
      const height = document.querySelector('.site-header')?.getBoundingClientRect().height ?? 0;
      if (
        top > 0 &&
        previous &&
        height !== previous.height &&
        Math.abs(top - previous.top - (height - previous.height)) <= 1
      ) {
        return;
      }
      previous = { top, height };
      compact = next;
      setScrolled(next);
    };
    onScroll();
    addEventListener('scroll', onScroll, { passive: true });
    return () => removeEventListener('scroll', onScroll);
  }, []);
  useDialogFocus(mobileOpen, menuPanel, () => setMobileOpen(false), {
    initial: '.mobile-menu-head button',
    trigger: menuButton,
  });
  useEffect(() => {
    if (!mobileOpen) return;
    const onResize = () => {
      if (!menuButton.current?.getClientRects().length) setMobileOpen(false);
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [mobileOpen]);
  useEffect(() => () => clearTimeout(megaTimer.current), []);
  const toggleLang = () => {
    const next = lang === 'en' ? 'ar' : 'en';
    setLang(next);
    trackEvent('language_change', { language: next });
  };
  const navLabel = (item) => t.nav[item.key];
  const close = () => setMobileOpen(false);
  return (
    <>
      <AnnouncementBar />
      <header
        ref={headerRef}
        className={`site-header${scrolled ? ' scrolled' : ''}`}
        data-hydrated="false"
      >
        <div className="container header-inner">
          <Link to="/" className="brand" aria-label={SITE.name}>
            <img
              src={SITE.logo}
              alt=""
              width="415"
              height="482"
              className="brand-logo brand-logo--header"
            />
          </Link>
          <nav className="desktop-nav" aria-label={t.a11y.mainNav}>
            {desktopNav.map((item) =>
              item.mega ? (
                <div
                  key={item.to}
                  className="nav-mega-wrap"
                  onMouseEnter={() => {
                    clearTimeout(megaTimer.current);
                    showMega();
                  }}
                  onMouseLeave={() => {
                    clearTimeout(megaTimer.current);
                    megaTimer.current = setTimeout(() => {
                      const focus = document.activeElement;
                      if (!focus?.closest('.nav-mega-wrap, #shop-mega-menu')) {
                        setMegaOpen(false);
                      }
                    }, 180);
                  }}
                >
                  <NavLink
                    to={item.to}
                    className="nav-link"
                    aria-expanded={megaOpen}
                    aria-controls="shop-mega-menu"
                    onKeyDown={(event) => {
                      if (event.key === 'Escape') setMegaOpen(false);
                      if (event.key === 'ArrowDown') {
                        event.preventDefault();
                        showMega();
                        requestAnimationFrame(() =>
                          /** @type {HTMLAnchorElement | null} */ (
                            document.querySelector('#shop-mega-menu a')
                          )?.focus(),
                        );
                      }
                    }}
                  >
                    {navLabel(item)}
                  </NavLink>
                </div>
              ) : (
                <NavLink key={item.to} to={item.to} end={item.to === '/'} className="nav-link">
                  {navLabel(item)}
                </NavLink>
              ),
            )}
          </nav>
          <div className="header-actions">
            <button
              className="icon-btn"
              ref={searchButton}
              onClick={() => {
                setMobileOpen(false);
                setMegaOpen(false);
                navigate(location.pathname + location.search + location.hash, {
                  state: { ...location.state, lhaSearchOverlay: true },
                  preventScrollReset: true,
                });
              }}
              aria-haspopup="dialog"
              aria-expanded={searchOpen}
              aria-label={t.a11y.openSearch}
            >
              <Icon name="search" />
            </button>
            <div className="desktop-utilities">
              <CurrencySelector compact />
              <button
                className="lang-text-btn"
                lang={lang === 'ar' ? 'en' : 'ar'}
                onClick={toggleLang}
              >
                {lang === 'en' ? 'العربية' : 'English'}
              </button>
              <Link
                className="icon-btn"
                to="/favorites"
                aria-label={pick({
                  en: `Favorites, ${wishlistCount} ${wishlistCount === 1 ? 'item' : 'items'}`,
                  ar: `المفضلة، ${wishlistCount}`,
                })}
              >
                <Icon name="heart" />
              </Link>
              <Link
                className="icon-btn"
                to="/compare"
                aria-label={`${pick({ en: 'Compare products', ar: 'مقارنة المنتجات' })}${compareCount ? `, ${compareCount}` : ''}`}
              >
                <Icon name="compare" />
                {compareCount > 0 && (
                  <span className="cart-count" aria-hidden="true">
                    {compareCount}
                  </span>
                )}
              </Link>
              <Link
                className="icon-btn"
                to="/account"
                aria-label={pick({ en: 'Account', ar: 'الحساب' })}
              >
                <Icon name="user" />
              </Link>
            </div>
            <Link
              className="icon-btn mobile-account-action"
              to="/account"
              aria-label={pick({ en: 'Account', ar: 'الحساب' })}
              onClick={() => trackEvent('account_header_click')}
            >
              <Icon name="user" />
            </Link>
            <button
              className="icon-btn cart-btn"
              onClick={() => {
                trackEvent('bag_header_click');
                openDrawer();
              }}
              aria-haspopup="dialog"
              aria-label={`${t.a11y.openCart}${count ? `, ${count}` : ''}`}
            >
              <Icon name="bag" />
              {count > 0 && (
                <span className="cart-count" aria-hidden="true">
                  {count > 99 ? '99+' : count}
                </span>
              )}
            </button>
            <button
              ref={menuButton}
              className="icon-btn mobile-more-action"
              onClick={() => {
                setMobileMounted(true);
                setMobileOpen(true);
              }}
              aria-expanded={mobileOpen}
              aria-controls="mobile-menu"
              aria-label={t.a11y.openMenu}
            >
              <Icon name="menu" />
            </button>
          </div>
        </div>
        <div
          id="shop-mega-menu"
          className={`mega-menu${megaOpen ? ' open' : ''}`}
          hidden={!megaOpen}
          onMouseEnter={() => clearTimeout(megaTimer.current)}
          onMouseLeave={() => {
            const focus = document.activeElement;
            if (!focus?.closest('.nav-mega-wrap, #shop-mega-menu')) {
              setMegaOpen(false);
            }
          }}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) setMegaOpen(false);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              setMegaOpen(false);
              /** @type {HTMLAnchorElement | null} */ (
                document.querySelector('.nav-mega-wrap .nav-link')
              )?.focus();
            }
          }}
        >
          {megaMounted && (
            <div className="container mega-inner">
              <div className="mega-col mega-featured">
                {megaMenu.featured.map((l) => (
                  <Link key={l.to} to={l.to}>
                    {t.nav[l.key]}
                  </Link>
                ))}
              </div>
              {megaMenu.columns.map((col) => (
                <div className="mega-col" key={pick(col.title)}>
                  <h3>{pick(col.title)}</h3>
                  {col.links.map((l) => (
                    <Link key={l.to} to={l.to}>
                      {pick(l.label)}
                    </Link>
                  ))}
                </div>
              ))}
            </div>
          )}
        </div>
      </header>
      <div
        className={`mobile-overlay${mobileOpen ? ' open' : ''}`}
        onClick={close}
        aria-hidden="true"
      />
      <div
        role="dialog"
        aria-modal={mobileOpen || undefined}
        tabIndex={-1}
        ref={menuPanel}
        id="mobile-menu"
        className={`mobile-menu${mobileOpen ? ' open' : ''}`}
        aria-label={t.a11y.mobileNav}
        aria-hidden={!mobileOpen}
        {...(!mobileOpen ? { inert: '' } : {})}
      >
        <div className="mobile-menu-head">
          <Link to="/" className="brand" onClick={close} aria-label={SITE.name}>
            <img
              src={SITE.logo}
              alt=""
              width="415"
              height="482"
              className="brand-logo brand-logo--header"
            />
          </Link>
          <button className="icon-btn" onClick={close} aria-label={t.a11y.closeMenu}>
            <Icon name="close" />
          </button>
        </div>
        {mobileMounted && (
          <>
            <nav className="mobile-menu-body" aria-label={t.a11y.mainNav}>
              {mainNav.map((item) =>
                item.mega ? (
                  <div key={item.to} className="mobile-accordion">
                    <button
                      className="mobile-accordion-btn"
                      aria-expanded={mobileShopOpen}
                      aria-controls={mobileShopOpen ? 'mobile-shop-links' : undefined}
                      onClick={() => setMobileShopOpen((v) => !v)}
                    >
                      <span>{navLabel(item)}</span>
                      <Icon name="chevron" className={mobileShopOpen ? 'rotated' : ''} />
                    </button>
                    {mobileShopOpen && (
                      <div id="mobile-shop-links" className="mobile-accordion-panel">
                        {megaMenu.featured.map((l) => (
                          <NavLink key={l.to} to={l.to} onClick={close} className="mobile-sublink">
                            {t.nav[l.key]}
                          </NavLink>
                        ))}
                        {megaMenu.columns.map((col) => (
                          <details className="menu-collection" key={col.links[0].to}>
                            <summary>
                              {pick(col.title)}
                              <Icon name="chevron" size={18} />
                            </summary>
                            <div>
                              {col.links.map((link) => (
                                <NavLink
                                  key={link.to}
                                  to={link.to}
                                  onClick={close}
                                  className="mobile-sublink"
                                >
                                  {pick(link.label)}
                                </NavLink>
                              ))}
                            </div>
                          </details>
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  <NavLink key={item.to} to={item.to} onClick={close} className="mobile-link">
                    {navLabel(item)}
                  </NavLink>
                ),
              )}
              <NavLink to="/favorites" onClick={close} className="mobile-link">
                {pick({ en: 'Favorites', ar: 'المفضلة' })}
                {wishlistCount > 0 && <bdi className="menu-count">{wishlistCount}</bdi>}
              </NavLink>
              <NavLink to="/compare" onClick={close} className="mobile-link">
                {pick({ en: 'Compare', ar: 'المقارنة' })}
                {compareCount > 0 && <bdi className="menu-count">{compareCount}</bdi>}
              </NavLink>
              <div className="mobile-menu-divider" aria-hidden="true" />
              {user ? (
                <div className="mobile-account-signed-in mobile-menu-integrated-account">
                  <span className="mobile-account-identity">
                    {user.user_metadata?.display_name || user.email}
                  </span>
                  <Link to="/account" onClick={close}>
                    {pick({ en: 'View Account', ar: 'عرض الحساب' })}
                  </Link>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        const result = await signOut();
                        if (result?.error) return;
                        const session = await refresh?.();
                        if (!session?.user) close();
                      } catch {
                        // Keep the menu open until a new session read can confirm sign-out.
                      }
                    }}
                  >
                    {pick({ en: 'Sign Out', ar: 'تسجيل الخروج' })}
                  </button>
                </div>
              ) : (
                <div
                  className="mobile-auth-links mobile-menu-integrated-account"
                  aria-label={pick({ en: 'Account access', ar: 'الدخول إلى الحساب' })}
                >
                  <Link to="/account?mode=signup" onClick={close}>
                    {pick({ en: 'Join Us', ar: 'انضم إلينا' })}
                  </Link>
                  <Link to="/account" onClick={close}>
                    {pick({ en: 'Sign In', ar: 'تسجيل الدخول' })}
                  </Link>
                </div>
              )}
            </nav>
            <div className="mobile-quick-actions">
              <NavLink to="/account" onClick={close}>
                <Icon name="user" />
                <span>{pick({ en: 'Account', ar: 'الحساب' })}</span>
              </NavLink>
              <button
                onClick={() => {
                  close();
                  openDrawer();
                }}
              >
                <Icon name="bag" />
                <span>{pick({ en: 'Bag', ar: 'الحقيبة' })}</span>
                {count > 0 && <b>{count}</b>}
              </button>
              <NavLink to="/order-tracking" onClick={close}>
                <Icon name="orders" />
                <span>{pick({ en: 'Orders', ar: 'الطلبات' })}</span>
              </NavLink>
              <NavLink to="/help" onClick={close}>
                <Icon name="help" />
                <span>{pick({ en: 'Help', ar: 'المساعدة' })}</span>
              </NavLink>
            </div>
          </>
        )}
        {/* WebKit can keep a newly inserted native select hidden when the
            same commit removes inert. Retain the controls in the shell. */}
        <div className="mobile-menu-foot">
          <CurrencySelector />
          <button className="menu-language" lang={lang === 'ar' ? 'en' : 'ar'} onClick={toggleLang}>
            <Icon name="globe" size={19} />
            {lang === 'en' ? 'العربية' : 'English'}
          </button>
        </div>
      </div>
      {searchOpen && (
        <Suspense fallback={null}>
          <SearchOverlay open onClose={() => navigate(-1)} triggerRef={searchButton} />
        </Suspense>
      )}
    </>
  );
});

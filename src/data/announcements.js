// ============================================================================
// ANNOUNCEMENT BAR  —  EDIT HERE. Set `enabled: false` to hide the bar.
// Multiple messages rotate. `link` is optional.
// ============================================================================

export const announcementBar = {
  enabled: true,
  rotateMs: 5000,
  messages: [
    {
      en: 'Explore Libya Hoops Academy online training.',
      ar: 'شوف برامج ليبيا هوبس أكاديمي أونلاين.',
      link: '/online-training',
    },
    {
      en: 'Explore the Academy gear collection.',
      ar: 'شوف مجموعة منتجات الأكاديمية.',
      link: '/shop?filter=new',
    },
    {
      en: 'Explore Academy events.',
      ar: 'شوف فعاليات الأكاديمية.',
      link: '/events',
    },
    {
      type: 'free-shipping',
      en: 'Free shipping threshold available.',
      ar: 'حد الشحن المجاني متاح.',
      link: '/shop',
    },
  ],
};

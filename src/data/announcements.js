import { SHIPPING_MESSAGES } from '../config/shipping';

export const announcementBar = {
  enabled: true,
  training: {
    en: 'Explore the online training programs',
    ar: 'اكتشف برامج التدريب أونلاين',
    link: '/online-training',
  },
  gear: { en: 'Explore academy gear', ar: 'اكتشف مستلزمات الأكاديمية', link: '/shop' },
  shop: { ...SHIPPING_MESSAGES.announcement, link: '/shipping-returns' },
};

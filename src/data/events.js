// ============================================================================
// EVENTS  —  EDITABLE DEMO DATA.
// `status`: 'open' | 'closed' | 'full' | 'ended'  (registration allowed only
// when 'open' AND remaining > 0 AND the deadline has not passed).
// Dates are ISO (YYYY-MM-DD). `price: 0` = free registration.
// ============================================================================

export const events = [
  {
    id: 'ev01',
    slug: 'summer-elite-camp-2026',
    status: 'closed',
    comingSoon: true,
    featured: true,
    category: 'camps',
    title: { en: 'LHA Elite Camp 2026', ar: 'معسكر LHA Elite 2026' },
    description: {
      en: 'A five-day intensive camp packed with skill development, competition and athletic training for committed players. Limited spots.',
      ar: 'معسكر مكثّف لخمسة أيام مليء بتطوير المهارات والمنافسة والتدريب البدني للاعبين الملتزمين. أماكن محدودة.',
    },
    coverImage: '/images/events/summer-camp.webp',
    gallery: [],
    startDate: '2026-08-10',
    endDate: '2026-08-14',
    startTime: '09:00',
    endTime: '13:00',
    timezone: 'Africa/Tripoli',
    venue: { en: 'LHA Academy Court', ar: 'ملعب أكاديمية LHA' },
    address: { en: 'Address to be confirmed', ar: 'العنوان سيتم تأكيده' },
    mapLink: '',
    ageGroup: { en: 'Ages 12–17', ar: 'الأعمار 12–17' },
    level: { en: 'Intermediate–Advanced', ar: 'متوسط–متقدم' },
    gender: { en: 'Open', ar: 'مفتوح' },
    capacity: 40,
    remaining: 12,
    price: 120,
    registrationDeadline: '2026-08-05',
    included: {
      en: ['Daily coaching', 'Camp jersey', 'Competition day', 'Certificate'],
      ar: ['تدريب يومي', 'قميص المعسكر', 'يوم المنافسة', 'شهادة'],
    },
    bring: {
      en: ['Basketball shoes', 'Water bottle', 'Training kit'],
      ar: ['حذاء كرة سلة', 'زجاجة ماء', 'ملابس تدريب'],
    },
    organizer: null,
    related: ['ev02', 'ev04'],
  },
  {
    id: 'ev02',
    slug: 'shooting-clinic-august',
    status: 'closed',
    comingSoon: true,
    featured: true,
    category: 'clinics',
    title: { en: 'LHA Shot Clinic', ar: 'ورشة LHA Shot' },
    description: {
      en: 'A focused half-day clinic dedicated to shooting mechanics, range and confidence. All levels welcome.',
      ar: 'ورشة نصف يوم مخصّصة لميكانيكا التسديد والمدى والثقة. جميع المستويات مرحّب بها.',
    },
    coverImage: '/images/events/shooting-clinic.webp',
    gallery: [],
    startDate: '2026-08-23',
    endDate: '2026-08-23',
    startTime: '10:00',
    endTime: '13:00',
    timezone: 'Africa/Tripoli',
    venue: { en: 'LHA Academy Court', ar: 'ملعب أكاديمية LHA' },
    address: { en: 'Address to be confirmed', ar: 'العنوان سيتم تأكيده' },
    mapLink: '',
    ageGroup: { en: 'Ages 10+', ar: 'الأعمار 10+' },
    level: { en: 'All levels', ar: 'جميع المستويات' },
    gender: { en: 'Open', ar: 'مفتوح' },
    capacity: 30,
    remaining: 18,
    price: 40,
    registrationDeadline: '2026-08-21',
    included: {
      en: ['Shooting coaching', 'Shot-tracking sheet'],
      ar: ['تدريب التسديد', 'ورقة تتبع التسديد'],
    },
    bring: { en: ['Basketball shoes', 'Water bottle'], ar: ['حذاء كرة سلة', 'زجاجة ماء'] },
    organizer: null,
    related: ['ev01'],
  },
  {
    id: 'ev03',
    slug: 'academy-tryouts-september',
    status: 'closed',
    comingSoon: true,
    category: 'tryouts',
    title: { en: 'LHA Select Tryouts', ar: 'اختبارات LHA Select' },
    description: {
      en: 'Open tryouts for placement into the academy development pathway. (Demo: currently full.)',
      ar: 'اختبارات مفتوحة للانضمام إلى مسار تطوير الأكاديمية. (تجريبي: مكتمل حالياً.)',
    },
    coverImage: '/images/events/tryouts.webp',
    gallery: [],
    startDate: '2026-09-06',
    endDate: '2026-09-06',
    startTime: '09:00',
    endTime: '12:00',
    timezone: 'Africa/Tripoli',
    venue: { en: 'LHA Academy Court', ar: 'ملعب أكاديمية LHA' },
    address: { en: 'Address to be confirmed', ar: 'العنوان سيتم تأكيده' },
    mapLink: '',
    ageGroup: { en: 'Ages 12–18', ar: 'الأعمار 12–18' },
    level: { en: 'All levels', ar: 'جميع المستويات' },
    gender: { en: 'Open', ar: 'مفتوح' },
    capacity: 50,
    remaining: 0,
    price: 0,
    registrationDeadline: '2026-09-03',
    included: { en: ['Assessment', 'Placement feedback'], ar: ['تقييم', 'ملاحظات التصنيف'] },
    bring: { en: ['Basketball shoes', 'Water bottle'], ar: ['حذاء كرة سلة', 'زجاجة ماء'] },
    organizer: null,
    related: ['ev01'],
  },
  {
    id: 'ev04',
    slug: '3x3-open-run',
    status: 'closed',
    comingSoon: true,
    category: 'open-runs',
    title: { en: 'LHA 3X3 Run', ar: 'فعالية LHA 3×3 Run' },
    description: {
      en: 'Competitive 3x3 open run. Bring your game — teams formed on the day. Casual, competitive, fun.',
      ar: 'جري مفتوح تنافسي 3×3. أحضر مستواك — تُشكّل الفرق في نفس اليوم. ودّي وتنافسي وممتع.',
    },
    coverImage: '/images/events/open-run.webp',
    gallery: [],
    startDate: '2026-09-20',
    endDate: '2026-09-20',
    startTime: '17:00',
    endTime: '20:00',
    timezone: 'Africa/Tripoli',
    venue: { en: 'LHA Academy Court', ar: 'ملعب أكاديمية LHA' },
    address: { en: 'Address to be confirmed', ar: 'العنوان سيتم تأكيده' },
    mapLink: '',
    ageGroup: { en: 'Ages 16+', ar: 'الأعمار 16+' },
    level: { en: 'Open', ar: 'مفتوح' },
    gender: { en: 'Open', ar: 'مفتوح' },
    capacity: 48,
    remaining: 24,
    price: 15,
    registrationDeadline: '2026-09-19',
    included: { en: ['Refereed games', 'Court time'], ar: ['مباريات محكّمة', 'وقت اللعب'] },
    bring: {
      en: ['Basketball shoes', 'Light & dark shirt'],
      ar: ['حذاء كرة سلة', 'قميص فاتح وآخر داكن'],
    },
    organizer: null,
    related: ['ev02'],
  },
  {
    id: 'ev05',
    slug: 'spring-skills-clinic-2026',
    status: 'closed',
    comingSoon: true,
    category: 'clinics',
    title: { en: 'LHA Spring Lab 2026', ar: 'مختبر مهارات LHA Spring 2026' },
    description: {
      en: 'A past skills clinic covering handling, finishing and footwork. (Demo: this event has ended.)',
      ar: 'ورشة مهارات سابقة غطّت التحكم والإنهاء وحركة القدمين. (تجريبي: انتهت هذه الفعالية.)',
    },
    coverImage: '/images/events/spring-clinic.webp',
    gallery: [],
    startDate: '2026-05-17',
    endDate: '2026-05-17',
    startTime: '10:00',
    endTime: '13:00',
    timezone: 'Africa/Tripoli',
    venue: { en: 'LHA Academy Court', ar: 'ملعب أكاديمية LHA' },
    address: { en: 'Address to be confirmed', ar: 'العنوان سيتم تأكيده' },
    mapLink: '',
    ageGroup: { en: 'Ages 10+', ar: 'الأعمار 10+' },
    level: { en: 'All levels', ar: 'جميع المستويات' },
    gender: { en: 'Open', ar: 'مفتوح' },
    capacity: 30,
    remaining: 0,
    price: 35,
    registrationDeadline: '2026-05-15',
    included: { en: ['Skills coaching'], ar: ['تدريب المهارات'] },
    bring: { en: ['Basketball shoes', 'Water bottle'], ar: ['حذاء كرة سلة', 'زجاجة ماء'] },
    organizer: null,
    related: ['ev02'],
  },
];

export const eventCategories = [
  { slug: 'camps', name: { en: 'Camps', ar: 'معسكرات' } },
  { slug: 'clinics', name: { en: 'Clinics', ar: 'ورش' } },
  { slug: 'tryouts', name: { en: 'Tryouts', ar: 'اختبارات' } },
  { slug: 'tournaments', name: { en: 'Tournaments', ar: 'بطولات' } },
  { slug: 'open-runs', name: { en: 'Open Runs', ar: 'جري مفتوح' } },
  { slug: 'workshops', name: { en: 'Workshops', ar: 'ورش عمل' } },
  { slug: 'registration', name: { en: 'Academy Registration', ar: 'تسجيل الأكاديمية' } },
  { slug: 'special', name: { en: 'Special Sessions', ar: 'جلسات خاصة' } },
];

// These five historic source records were supplied as EDITABLE DEMO DATA.
// None has evidence of a real announced or completed academy event; do NOT
// publish them, invent new dates, or sell registrations from these records.
// A real record may go live ONLY with explicit verified: true, actual dates,
// signed-off details and approved visual assets.
export const publishedEvents = () => events.filter((e) => e.verified === true);
export const getEvent = (slug) => publishedEvents().find((e) => e.slug === slug);

const startOfTodayTripoli = () => {
  const date = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Africa/Tripoli',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const part = (name) => date.find((value) => value.type === name)?.value || '';
  return `${part('year')}-${part('month')}-${part('day')}`;
};

export const isEventEnded = (event, today = startOfTodayTripoli()) =>
  event.status === 'ended' ||
  Boolean((event.endDate || event.startDate) && (event.endDate || event.startDate) < today);
export const canRegister = (event, today = startOfTodayTripoli()) =>
  event.verified === true &&
  event.status === 'open' &&
  !event.comingSoon &&
  event.remaining > 0 &&
  event.startDate >= today &&
  event.registrationDeadline >= today;
export const upcomingEvents = (today = startOfTodayTripoli()) =>
  publishedEvents()
    .filter((event) => event.startDate && !event.comingSoon && !isEventEnded(event, today))
    .sort((a, b) => a.startDate.localeCompare(b.startDate));
export const pastEvents = (today = startOfTodayTripoli()) =>
  publishedEvents()
    .filter((event) => !event.comingSoon && isEventEnded(event, today))
    .sort((a, b) => b.startDate.localeCompare(a.startDate));
export const featuredEvents = (today = startOfTodayTripoli()) =>
  upcomingEvents(today).filter((event) => event.featured);
export const relatedEvents = (event, limit = 3) =>
  (event?.related || [])
    .map((id) => publishedEvents().find((other) => other.id === id))
    .filter(Boolean)
    .slice(0, limit);

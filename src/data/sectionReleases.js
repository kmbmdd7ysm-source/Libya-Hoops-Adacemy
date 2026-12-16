// Photos are editorial covers. Replace the source (and optional mobile crop) when the academy shoot is ready.
export const releaseArt = {
  coaches: {
    src: '/images/programs/membership.opt.webp',
    focus: '55% 43%',
    mobileFocus: '57% 44%',
  },
  events: { src: '/images/events/summer-camp.opt.webp', focus: '52% 42%', mobileFocus: '52% 38%' },
  programs: {
    src: '/images/programs/shooting-lab.opt.webp',
    focus: '50% 43%',
    mobileFocus: '50% 38%',
  },
  accessories: {
    src: '/images/categories/courtside-bench.webp',
    mobileSrc: '/images/categories/courtside-bench-mobile.webp',
    focus: '50% 55%',
  },
  clothing: { src: '/images/categories/clothing-hero-player.opt.webp', focus: '50% 38%' },
};

const gearFocus = {
  balls: '20% 50%',
  hats: '42% 50%',
  towels: '68% 50%',
  'sleeves-and-armbands': '89% 55%',
};

export function collectionArtwork(category, subcategory, state) {
  if (category === 'accessories' && state === 'empty') {
    return { ...releaseArt.accessories, mobileFocus: gearFocus[subcategory] || '50% 50%' };
  }
  if (category === 'accessories') {
    return { src: '/images/categories/accessories-hero-player.opt.webp', focus: '50% 49%' };
  }
  return releaseArt.clothing;
}

export const releaseCopy = {
  soon: { en: 'Coming soon', ar: 'قريباً' },
  coaches: {
    title: { en: 'Our coaches', ar: 'مدرّبو الأكاديمية' },
    description: {
      en: 'Meet the coaches and see what each one trains when the roster is announced.',
      ar: 'مع إعلان الطاقم، تعرّف على كل مدرّب وشن يدرّب في الملعب.',
    },
  },
  events: {
    title: { en: 'Academy events', ar: 'فعاليات الأكاديمية' },
    description: {
      en: 'Find dates, courts and registration here once events are confirmed.',
      ar: 'تلقى هنا الموعد والملعب وطريقة التسجيل مع إعلان كل فعالية.',
    },
  },
  programs: {
    title: { en: 'On-court training', ar: 'التدريب في الملعب' },
    status: { en: 'Registration coming soon', ar: 'التسجيل قريباً' },
    description: {
      en: 'Find your program by age, level or skill. Registration opens once sessions are confirmed.',
      ar: 'اختار برنامجك حسب عمرك أو مستواك أو المهارة اللي تبي تطوّرها. يفتح التسجيل بعد تأكيد الحصص.',
    },
    empty: {
      en: 'On-court sessions are in preparation. Program details and registration will appear here.',
      ar: 'نجهّز لحصص التدريب في الملعب. هنا تلقى تفاصيل البرامج والتسجيل وقت الإعلان.',
    },
  },
  emptyCollection: {
    en: 'The first pieces will appear here at release.',
    ar: 'تلقى هنا أول قطع المجموعة وقت نزولها.',
  },
  previewCollection: {
    en: 'Preview the collection ahead of its release. Ordering opens when the pieces are available.',
    ar: 'شوف قطع المجموعة قبل نزولها. يفتح الطلب وقت تتوفّر.',
  },
};

// Distinguish shared collections (e.g. socks) in both static and live metadata.
export function collectionDescription(category, sub, state, pick, summary) {
  if (!category) return summary;
  const name = [pick(category.name), sub && pick(sub.name)].filter(Boolean).join(' · ');
  const detail =
    state === 'open'
      ? summary
      : pick(releaseCopy.soon) +
        '. ' +
        pick(state === 'empty' ? releaseCopy.emptyCollection : releaseCopy.previewCollection);
  return name + '. ' + detail;
}

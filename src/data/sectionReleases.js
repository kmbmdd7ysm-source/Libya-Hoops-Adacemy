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
      en: 'Meet the people behind the training. Their profiles and specialties will be here when the roster is announced.',
      ar: 'هنا تتعرّف على الناس اللي ورا التدريب. مع إعلان طاقم الأكاديمية، تلقى نبذة عن كل مدرّب وتخصّصه.',
    },
  },
  events: {
    title: { en: 'Academy events', ar: 'فعاليات الأكاديمية' },
    description: {
      en: 'The next time we hit the court together, you’ll find the date, location and registration details here.',
      ar: 'أول ما يتأكّد موعد الفعالية الجاية، تلقى هنا اليوم والملعب وكيف تسجّل.',
    },
  },
  programs: {
    title: { en: 'On-court training', ar: 'التدريب في الملعب' },
    status: { en: 'Registration coming soon', ar: 'التسجيل قريباً' },
    description: {
      en: 'Explore the training by age, level and skill. Dates and sign-ups will follow when sessions are confirmed.',
      ar: 'تعرّف على برامج الملعب حسب عمرك ومستواك والمهارة اللي تبي تطوّرها. نعلن المواعيد والتسجيل لما تتأكّد الحصص.',
    },
    empty: {
      en: 'On-court sessions are in preparation. Program details and registration will appear here.',
      ar: 'نجهّز لحصص التدريب في الملعب. هنا تلقى تفاصيل البرامج والتسجيل وقت الإعلان.',
    },
  },
  emptyCollection: {
    en: 'The first pieces in this collection will appear here. Explore the rest of the shop in the meantime.',
    ar: 'أول قطع المجموعة تلقاها هنا وقت نزولها. تقدر توا تشوف باقي المتجر.',
  },
  previewCollection: {
    en: 'Preview the collection ahead of its release. Ordering opens when the pieces are available.',
    ar: 'شوف قطع المجموعة قبل نزولها. يفتح الطلب وقت تتوفّر.',
  },
};

import { suppliedTrainingCatalog } from './suppliedTrainingCatalog.js';

// Source-file catalog is intentionally not purchasable until pricing, delivery files
// and commercial redistribution permissions are confirmed.
export const suppliedTrainingPrograms = suppliedTrainingCatalog.map((item) => ({
  id: `source-${item.id}`,
  slug: `source-${item.id}`,
  category: 'source-program',
  title: item.title,
  description: item.caption,
  marketingCaption: item.caption,
  available: false,
  sourceDocument: item.source,
  price: null,
  coverImage: null,
  level: { en: 'See program details', ar: 'اطّلع على تفاصيل البرنامج' },
  duration: item.weeks
    ? { en: `${item.weeks} weeks`, ar: `${item.weeks} أسبوعاً` }
    : { en: 'To be confirmed', ar: 'لم تُحدّد بعد' },
  includedResources: {
    en: ['Program outline only'],
    ar: ['معاينة لمحتوى البرنامج فقط'],
  },
  curriculum: item.sections
    ? item.sections.map((section, index) => ({
        title: { en: section, ar: item.sectionsAr?.[index] || section },
        lessons: { en: [], ar: [] },
      }))
    : [],
  deliveryType: {
    en: 'Digital file, currently unavailable',
    ar: 'ملف رقمي غير متاح حالياً',
  },
  related: [],
}));

// ============================================================================
// ONLINE TRAINING (digital programs)  —  EDITABLE DEMO DATA.
// These are purchasable digital items and can be added to the same cart.
// `available: false` shows the program as "coming soon" and blocks purchase.
// `coach` is a coach slug (coaches.js) or null. `trailerUrl` optional.
// ============================================================================

export const onlineTraining = [
  {
    id: 'ot10',
    slug: 'vert-code-elite',
    available: true,
    featured: true,
    category: 'performance',
    title: { en: 'LHA Flight', ar: 'برنامج LHA Flight' },
    description: {
      en: 'Build your vertical jump and speed with progressive strength, agility and plyometric work. Follow weekly training progressions, track performance and plan your recovery.',
      ar: 'طوّر قفزتك العمودية وسرعتك بتمارين متدرّجة للقوة والرشاقة والقفز البليومتري. اتبع الخطة الأسبوعية وتابع أداءك ونظّم فترات الاستشفاء.',
    },
    marketingCaption: {
      en: 'Build explosive takeoffs and stay in control as you change direction.',
      ar: 'طوّر قوة الارتقاء وسرعة تغيير الاتجاه مع الحفاظ على توازنك.',
    },
    coverImage: '/images/training/vert-code-elite.webp',
    price: 25,
    purchaseOptions: [
      {
        id: 'monthly',
        label: { en: 'Monthly Access', ar: 'وصول لمدة شهر' },
        duration: { en: '1 month', ar: 'شهر واحد' },
        price: 25,
      },
      {
        id: 'annual',
        sessions: 260,
        label: { en: 'Full 12-Month Program', ar: 'البرنامج الكامل لمدة 12 شهراً' },
        duration: { en: '12 months', ar: '12 شهراً' },
        price: 280,
        compareAt: 300,
        savings: { en: 'Save $20', ar: 'وفر 20$' },
      },
    ],
    level: { en: 'Advanced', ar: 'متقدم' },
    recommendedAge: { en: 'Ages 15+', ar: '15 سنة فأكثر' },
    duration: { en: '12 months · 5 days/week', ar: '12 شهراً · 5 أيام أسبوعياً' },
    sessions: 260,
    equipment: { en: ['Weight room'], ar: ['صالة أثقال'] },
    outcomes: {
      en: ['Vertical jump', 'Speed', 'Explosiveness'],
      ar: ['القفزة العمودية', 'السرعة', 'القوة الانفجارية'],
    },
    forWho: {
      en: 'Advanced athletes with experience in resistance training.',
      ar: 'للرياضيين المتقدمين ممن لديهم خبرة في تمارين المقاومة.',
    },
    programHighlights: {
      en: [
        'Progressive strength and explosive jump training',
        'Plyometrics, acceleration and change-of-direction work',
        'Core, mobility and recovery sessions',
        'Training intensity and weekly structure vary by phase',
      ],
      ar: [
        'تمارين متدرّجة للقوة والارتقاء',
        'تمارين القفز والتسارع وتغيير الاتجاه',
        'حصص لتقوية الجذع وتحسين الحركة والاستشفاء',
        'تتغيّر شدة التمارين وتوزيعها الأسبوعي حسب المرحلة',
      ],
    },
    phasePreview: [
      {
        phase: 5,
        title: { en: 'Strength and power', ar: 'القوة والقدرة الانفجارية' },
        days: {
          en: 'Combine lower-body strength and explosive work with core exercises.',
          ar: 'تمارين القوة والحركة الانفجارية للجزء السفلي من الجسم مع تمارين الجذع.',
        },
      },
      {
        phase: 6,
        title: { en: 'Strength and plyometrics', ar: 'القوة والقفز البليومتري' },
        days: {
          en: 'Pair strength work with a focus on plyometrics, core stability and mobility.',
          ar: 'اجمع بين القوة وتمارين القفز مع التركيز على ثبات الجذع ومرونة الحركة.',
        },
      },
      {
        phase: 7,
        title: { en: 'Agility and plyometrics', ar: 'الرشاقة والقفز البليومتري' },
        days: {
          en: 'Two days of agility and plyometrics and two of lower-body strength, plus core and mobility work.',
          ar: 'يومان للرشاقة والقفز ويومان لتقوية الجزء السفلي من الجسم، مع تمارين الجذع ومرونة الحركة.',
        },
      },
      {
        phase: 8,
        title: { en: 'Higher training frequency', ar: 'تدريب رياضي بتكرار أسبوعي أعلى' },
        days: {
          en: 'Six days a week of agility, plyometrics, lower-body strength, core and mobility work.',
          ar: 'ستة أيام تدريب أسبوعياً تشمل الرشاقة والقفز وتقوية الجزء السفلي من الجسم وتمارين الجذع ومرونة الحركة.',
        },
      },
    ],
    curriculum: [
      {
        title: { en: 'Phase 1 · Base', ar: 'المرحلة 1 · الأساس' },
        lessons: {
          en: [
            'Movement quality and landing mechanics',
            'Strength and joint stability',
            'Injury-risk reduction habits',
          ],
          ar: ['جودة الحركة وأسلوب الهبوط', 'القوة وثبات المفاصل', 'عادات للحد من خطر الإصابة'],
        },
      },
      {
        title: { en: 'Phase 2 · Load & Redirect', ar: 'المرحلة 2 · التحميل وإعادة التوجيه' },
        lessons: {
          en: ['Eccentric strength', 'Tendon energy storage', 'Fast change of direction'],
          ar: ['القوة اللامركزية', 'تخزين الطاقة في الأوتار', 'تغيير الاتجاه السريع'],
        },
      },
      {
        title: { en: 'Phase 3 · Explode', ar: 'المرحلة 3 · القوة الانفجارية' },
        lessons: {
          en: ['Rate of force development', 'Concentric power', 'First-step acceleration'],
          ar: ['سرعة إنتاج القوة', 'القوة الانفجارية', 'تسارع الخطوة الأولى'],
        },
      },
      {
        title: { en: 'Phase 4 · Spring', ar: 'المرحلة 4 · المرونة الارتدادية' },
        lessons: {
          en: ['Elasticity and stiffness', 'One-foot and two-foot jumping', 'Reactive plyometrics'],
          ar: ['المرونة والصلابة', 'القفز بقدم وقدمين', 'تمارين القفز التفاعلي'],
        },
      },
    ],
    includedResources: {
      en: ['Nutrition', 'Jump mechanics', 'Recovery', 'Mentality', 'Knee guide'],
      ar: ['التغذية', 'أسلوب القفز', 'الاستشفاء', 'العقلية', 'دليل الركبة'],
    },
    deliveryType: { en: 'Digital plan and guides', ar: 'خطة رقمية وأدلة' },
    coach: null,
    related: ['ot11'],
  },
  {
    id: 'ot11',
    slug: 'overtime-athletes-performance',
    available: true,
    featured: true,
    category: 'performance',
    title: { en: 'LHA Force', ar: 'برنامج LHA Force' },
    description: {
      en: 'Across 12 weeks, combine sprint drills, plyometrics and strength work. Practice accelerating, slowing down and changing direction while staying in control.',
      ar: 'على مدى 12 أسبوعاً، تجمع الخطة بين العدو السريع وتمارين القفز البليومتري والقوة. تدرّب على التسارع والتباطؤ وتغيير الاتجاه مع الحفاظ على تحكّمك في الحركة.',
    },
    marketingCaption: {
      en: 'Develop speed and power for quick starts, stops and cuts on the court.',
      ar: 'طوّر سرعتك وقوتك للانطلاق والتوقف وتغيير الاتجاه في الملعب.',
    },
    coverImage: '/images/training/overtime-athletes-performance.webp',
    price: 90,
    level: { en: 'Intermediate to advanced', ar: 'متوسط إلى متقدم' },
    recommendedAge: { en: 'Ages 15+', ar: '15 سنة فأكثر' },
    duration: { en: '12 weeks · 4 days/week', ar: '12 أسبوعاً · 4 أيام أسبوعياً' },
    sessions: 48,
    equipment: {
      en: ['Weight room', 'Medicine ball', 'Sprint space'],
      ar: ['صالة أثقال', 'كرة طبية', 'مساحة للعدو السريع'],
    },
    outcomes: {
      en: ['Speed', 'Power', 'Strength', 'Change of direction'],
      ar: ['السرعة', 'القوة الانفجارية', 'القوة', 'تغيير الاتجاه'],
    },
    forWho: {
      en: 'Athletes looking for a structured weekly plan to develop power.',
      ar: 'للرياضيين الذين يريدون تطوير القوة الانفجارية وفق خطة أسبوعية منظّمة.',
    },
    curriculum: [
      {
        title: {
          en: 'Day 1 · Plyometrics + Lower Strength',
          ar: 'اليوم 1 · تمارين القفز البليومتري + قوة الجزء السفلي',
        },
        lessons: {
          en: ['Landing mechanics', 'Jump progressions', 'Lower-body strength'],
          ar: ['أسلوب الهبوط', 'تمارين القفز المتدرّجة', 'قوة الجزء السفلي'],
        },
      },
      {
        title: { en: 'Day 2 · Speed + Upper Strength', ar: 'اليوم 2 · سرعة + قوة الجزء العلوي' },
        lessons: {
          en: ['Acceleration technique', 'Sprint mechanics', 'Upper-body strength'],
          ar: ['تقنية التسارع', 'أسلوب العدو السريع', 'قوة الجزء العلوي'],
        },
      },
      {
        title: {
          en: 'Days 3–4 · Change of direction and power',
          ar: 'اليومان 3–4 · تغيير الاتجاه + القوة الانفجارية',
        },
        lessons: {
          en: ['Deceleration', 'Reactive change of direction', 'Medicine-ball power'],
          ar: ['التباطؤ', 'تغيير الاتجاه التفاعلي', 'القوة بالكرة الطبية'],
        },
      },
    ],
    includedResources: {
      en: ['Goal tracker', 'Dynamic warm-up', 'Deload weeks'],
      ar: ['متتبع الأهداف', 'إحماء ديناميكي', 'أسابيع تخفيف'],
    },
    deliveryType: { en: 'PDF program', ar: 'برنامج بصيغة PDF' },
    coach: null,
    related: ['ot10'],
  },
  {
    id: 'ot12',
    slug: 'bodyweight-work',
    available: true,
    category: 'strength',
    title: { en: 'LHA Base', ar: 'برنامج LHA Base' },
    description: {
      en: 'Each phase builds movement control, mobility, muscular endurance and conditioning. Progress through bodyweight exercises with alternatives for each stage.',
      ar: 'تساعدك كل مرحلة على تحسين التحكم في الحركة ومرونة المفاصل والتحمل العضلي واللياقة. تتدرّج صعوبة تمارين وزن الجسم مع توفّر بدائل للتمارين.',
    },
    marketingCaption: {
      en: 'Build strength, balance and conditioning at home with bodyweight exercises.',
      ar: 'طوّر قوتك وتوازنك ولياقتك في المنزل بتمارين وزن الجسم.',
    },
    coverImage: '/images/training/bodyweight-work.webp',
    price: 15,
    purchaseOptions: [
      {
        id: 'one-month',
        label: { en: '1 Month', ar: 'شهر واحد' },
        duration: { en: '1 month', ar: 'شهر واحد' },
        price: 15,
      },
      {
        id: 'three-months',
        label: { en: '3 Months', ar: '3 أشهر' },
        duration: { en: '3 months', ar: '3 أشهر' },
        price: 40,
        compareAt: 45,
        savings: { en: 'Save $5', ar: 'وفر 5$' },
      },
      {
        id: 'six-months',
        label: { en: '6 Months', ar: '6 أشهر' },
        duration: { en: '6 months', ar: '6 أشهر' },
        price: 65,
        compareAt: 90,
        savings: { en: 'Save $25', ar: 'وفر 25$' },
      },
    ],
    level: { en: 'All levels', ar: 'جميع المستويات' },
    recommendedAge: { en: 'Ages 13+', ar: '13 سنة فأكثر' },
    duration: { en: '3 months · 4–5 days/week', ar: '3 أشهر · 4–5 أيام أسبوعياً' },
    sessions: 54,
    equipment: { en: ['Open space'], ar: ['مساحة مفتوحة'] },
    outcomes: { en: ['Strength', 'Mobility', 'Conditioning'], ar: ['القوة', 'الحركة', 'اللياقة'] },
    forWho: {
      en: 'Athletes training at home or without access to a gym.',
      ar: 'لمن يتدرّبون في المنزل أو من دون صالة رياضية.',
    },
    curriculum: [
      {
        title: { en: 'Foundation', ar: 'التأسيس' },
        lessons: {
          en: ['Core control', 'Push, pull and squat patterns', 'Mobility'],
          ar: ['التحكم بالجذع', 'أنماط الدفع والسحب والقرفصاء', 'الحركة'],
        },
      },
      {
        title: { en: 'Progressive Strength', ar: 'القوة المتدرجة' },
        lessons: {
          en: ['Tempo work', 'Single-leg strength', 'Advanced push-up variations'],
          ar: ['التحكم بالإيقاع', 'القوة على قدم واحدة', 'تنويعات ضغط متقدمة'],
        },
      },
      {
        title: { en: 'Athletic Conditioning', ar: 'اللياقة الرياضية' },
        lessons: {
          en: ['Intervals', 'Low-impact plyometrics', 'Work-capacity circuits'],
          ar: [
            'فترات عالية الكثافة',
            'تمارين القفز البليومتري منخفض التأثير',
            'دوائر تدريبية لزيادة التحمّل',
          ],
        },
      },
    ],
    includedResources: {
      en: ['Progressions', 'Substitutions', 'Recovery'],
      ar: ['التدرّج في التمارين', 'بدائل للتمارين', 'إرشادات الاستشفاء'],
    },
    deliveryType: { en: 'Digital plan', ar: 'خطة رقمية' },
    coach: null,
    related: ['ot13'],
  },
  {
    id: 'ot13',
    slug: 'full-body-strength',
    available: true,
    category: 'strength',
    title: { en: 'LHA Build', ar: 'برنامج LHA Build' },
    description: {
      en: 'Train your whole body in phases focused on strength, muscle development and power. The plan sets loading targets and explains when to progress and how to recover.',
      ar: 'يشمل البرنامج مراحل لبناء العضلات وتطوير القوة والقدرة الانفجارية في الجسم بالكامل. تحدد الخطة الأوزان المستهدفة وكيفية زيادتها وإرشادات الاستشفاء.',
    },
    marketingCaption: {
      en: 'Turn full-body strength work in the gym into power on the court.',
      ar: 'طوّر قوة جسمك بالكامل في الصالة لتحسّن أداءك في الملعب.',
    },
    coverImage: '/images/training/full-body-strength.webp',
    price: 20,
    purchaseOptions: [
      {
        id: 'one-month',
        label: { en: '1 Month', ar: 'شهر واحد' },
        duration: { en: '1 month', ar: 'شهر واحد' },
        price: 20,
        includedResources: { en: [], ar: [] },
      },
      {
        id: 'three-months',
        label: { en: '3 Months', ar: '3 أشهر' },
        duration: { en: '3 months', ar: '3 أشهر' },
        price: 50,
        includedResources: { en: ['3-month track'], ar: ['مسار 3 أشهر'] },
        compareAt: 60,
        savings: { en: 'Save $10', ar: 'وفر 10$' },
      },
      {
        id: 'six-months',
        label: { en: '6 Months', ar: '6 أشهر' },
        duration: { en: '6 months', ar: '6 أشهر' },
        price: 100,
        includedResources: { en: ['6-month progression'], ar: ['تدرّج 6 أشهر'] },
        compareAt: 120,
        savings: { en: 'Save $20', ar: 'وفر 20$' },
      },
    ],
    level: { en: 'Intermediate', ar: 'متوسط' },
    recommendedAge: { en: 'Ages 15+', ar: '15 سنة فأكثر' },
    duration: { en: '3–6 months · 4–5 days/week', ar: '3–6 أشهر · 4–5 أيام أسبوعياً' },
    sessions: 108,
    equipment: { en: ['Full gym'], ar: ['صالة رياضية متكاملة'] },
    outcomes: {
      en: ['Total-body strength', 'Lean muscle', 'Durability'],
      ar: ['قوة الجسم', 'الكتلة العضلية', 'التحمل'],
    },
    forWho: {
      en: 'Athletes working toward long-term strength gains.',
      ar: 'للرياضيين الذين يهدفون إلى زيادة قوتهم على المدى الطويل.',
    },
    curriculum: [
      {
        title: { en: 'Strength Foundation', ar: 'أساس القوة' },
        lessons: {
          en: ['Squat, hinge, push and pull', 'Technique standards', 'Progressive overload'],
          ar: ['القرفصاء وثني الورك والدفع والسحب', 'أسس الأداء الصحيح', 'التحميل التدريجي'],
        },
      },
      {
        title: { en: 'Muscle & Durability', ar: 'العضلات والتحمل' },
        lessons: {
          en: ['Hypertrophy blocks', 'Unilateral strength', 'Core and tissue capacity'],
          ar: ['مراحل تضخم عضلي', 'قوة أحادية الجانب', 'قدرة الجذع والأنسجة'],
        },
      },
      {
        title: { en: 'Athletic Power', ar: 'القوة الرياضية' },
        lessons: {
          en: ['Explosive lifts', 'Contrast training', 'Speed-strength'],
          ar: ['رفعات انفجارية', 'تدريب متباين', 'قوة السرعة'],
        },
      },
    ],
    includedResources: {
      en: ['3-month track', '6-month progression'],
      ar: ['مسار 3 أشهر', 'تدرج 6 أشهر'],
    },
    deliveryType: { en: 'Digital plan', ar: 'خطة رقمية' },
    coach: null,
    related: ['ot12', 'ot14'],
  },
  {
    id: 'ot14',
    slug: 'full-week-legs',
    available: true,
    category: 'strength',
    title: { en: 'LHA Leg Drive', ar: 'برنامج LHA Leg Drive' },
    description: {
      en: 'Three sessions a week for eight weeks pair progressive strength work with athletic movement. Focus on leg strength, balance, power and durability.',
      ar: 'تجمع ثلاث حصص أسبوعية على مدى ثمانية أسابيع بين تمارين القوة المتدرّجة والحركة الرياضية، مع التركيز على تقوية الساقين والتوازن والقوة الانفجارية والتحمّل.',
    },
    marketingCaption: {
      en: 'Build leg strength and stay balanced on one foot.',
      ar: 'قوِّ ساقيك وحافظ على توازنك على قدم واحدة.',
    },
    coverImage: '/images/training/full-week-legs.webp',
    price: 55,
    level: { en: 'Intermediate', ar: 'متوسط' },
    recommendedAge: { en: 'Ages 15+', ar: '15 سنة فأكثر' },
    duration: { en: '8 weeks · 3 days/week', ar: '8 أسابيع · 3 أيام أسبوعياً' },
    sessions: 24,
    equipment: { en: ['Weight room'], ar: ['صالة أثقال'] },
    outcomes: {
      en: ['Leg strength', 'Power', 'Balance'],
      ar: ['قوة الساقين', 'القوة الانفجارية', 'التوازن'],
    },
    forWho: {
      en: 'Athletes who want to focus on lower-body strength and control.',
      ar: 'للرياضيين الذين يركّزون على تقوية الجزء السفلي من الجسم وتحسين التحكم فيه.',
    },
    curriculum: [
      {
        title: { en: 'Day 1 · Strength', ar: 'اليوم 1 · القوة' },
        lessons: {
          en: ['Squat pattern', 'Posterior-chain strength', 'Core stability'],
          ar: ['نمط القرفصاء', 'قوة السلسلة الخلفية', 'ثبات الجذع'],
        },
      },
      {
        title: { en: 'Day 2 · Unilateral Control', ar: 'اليوم 2 · التحكم والتوازن على قدم واحدة' },
        lessons: {
          en: ['Single-leg strength', 'Balance', 'Knee and ankle control'],
          ar: ['القوة على قدم واحدة', 'التوازن', 'التحكم بالركبة والكاحل'],
        },
      },
      {
        title: { en: 'Day 3 · Power', ar: 'اليوم 3 · القوة الانفجارية' },
        lessons: {
          en: ['Jump progressions', 'Fast force production', 'Athletic conditioning'],
          ar: ['تمارين القفز المتدرّجة', 'إنتاج القوة السريع', 'اللياقة الرياضية'],
        },
      },
    ],
    includedResources: {
      en: ['Three-day split', 'Progressive loading'],
      ar: ['تقسيم 3 أيام', 'تحميل متدرج'],
    },
    deliveryType: { en: 'Digital plan', ar: 'خطة رقمية' },
    coach: null,
    related: ['ot13'],
  },

  {
    id: 'ot01',
    slug: 'complete-ball-handling',
    available: true,
    featured: true,
    category: 'ball-handling',
    title: { en: 'LHA Handle', ar: 'برنامج LHA Handle' },
    description: {
      en: 'Over four weeks, progress from stationary dribbling to reading the defense on the move. Daily drills target control, your weaker hand, changes of pace and game combinations.',
      ar: 'خلال أربعة أسابيع، انتقل من المحاورة في الثبات إلى قراءة الدفاع أثناء الحركة. ركّز يومياً على التحكم بالكرة وتطوير اليد الأضعف وتغيير الإيقاع ودمج الحركات.',
    },
    marketingCaption: {
      en: 'Change pace and keep control of the ball under pressure with either hand.',
      ar: 'غيّر إيقاع اللعب وحافظ على تحكّمك بالكرة تحت الضغط بكلتا اليدين.',
    },
    coverImage: '/images/training/ball-handling.webp',
    trailerUrl: '',
    price: 20,
    compareAt: 59,
    level: { en: 'All levels', ar: 'جميع المستويات' },
    recommendedAge: { en: 'Ages 12+', ar: '12 سنة فأكثر' },
    duration: { en: '4 weeks', ar: '4 أسابيع' },
    sessions: 24,
    equipment: { en: ['Basketball', 'Open space'], ar: ['كرة سلة', 'مساحة مفتوحة'] },
    outcomes: {
      en: ['Tighter, faster handle', 'Confidence under pressure', 'Better weak-hand control'],
      ar: ['تحكم أسرع وأدق', 'ثقة تحت الضغط', 'تحكم أفضل باليد الضعيفة'],
    },
    forWho: {
      en: 'Players who want more control when facing live defense.',
      ar: 'للاعبين الذين يسعون إلى تحسين التحكم بالكرة في مواجهة المدافعين.',
    },
    curriculum: [
      {
        title: { en: 'Week 1 · Foundations', ar: 'الأسبوع 1 · الأساسيات' },
        lessons: {
          en: ['Hand positioning', 'Pound series', 'Control dribbles'],
          ar: ['وضع اليد', 'تمارين المحاورة القوية', 'المحاورة مع التحكم بالكرة'],
        },
      },
      {
        title: { en: 'Week 2 · Combos', ar: 'الأسبوع 2 · دمج الحركات' },
        lessons: {
          en: ['Crossover chains', 'Between-the-legs', 'Behind-the-back'],
          ar: ['تبديل الكرة بين اليدين', 'بين الساقين', 'خلف الظهر'],
        },
      },
      {
        title: { en: 'Weeks 3–4 · Game Application', ar: 'الأسابيع 3–4 · التطبيق' },
        lessons: {
          en: ['Change of pace', 'Creating separation', 'Live reads'],
          ar: ['تغيير الإيقاع', 'صنع المساحة', 'قراءة الدفاع أثناء اللعب'],
        },
      },
    ],
    includedResources: {
      en: ['Downloadable drill sheet', 'Progress tracker', 'Program access'],
      ar: ['ورقة تمارين للتحميل', 'متتبع التقدم', 'الوصول إلى البرنامج'],
    },
    deliveryType: { en: 'On-demand video and PDF', ar: 'فيديو عند الطلب وملف PDF' },
    coach: null,
    related: ['ot02', 'ot06'],
  },
  {
    id: 'ot02',
    slug: 'shooting-mechanics',
    available: true,
    featured: true,
    category: 'shooting',
    title: { en: 'LHA Pure Shot', ar: 'برنامج LHA Pure Shot' },
    description: {
      en: 'Four weeks of shooting drills cover balance, alignment, release, footwork and range at game speed. Follow daily shot targets and check your progress.',
      ar: 'على مدى أربعة أسابيع، تدرّب على التوازن ووضعية الجسم وحركة التصويب والقدمين وزيادة المدى بإيقاع المباراة. اتبع أهداف التصويب اليومية وتابع تقدّمك.',
    },
    marketingCaption: {
      en: 'Find a consistent shooting motion and extend your range at game speed.',
      ar: 'ثبّت حركة التصويب ووسّع مداك بإيقاع المباراة.',
    },
    coverImage: '/images/training/shooting.webp',
    trailerUrl: '',
    price: 25,
    compareAt: 65,
    level: { en: 'All levels', ar: 'جميع المستويات' },
    recommendedAge: { en: 'Ages 12+', ar: '12 سنة فأكثر' },
    duration: { en: '4 weeks', ar: '4 أسابيع' },
    sessions: 20,
    equipment: { en: ['Basketball', 'Hoop'], ar: ['كرة سلة', 'سلة'] },
    outcomes: {
      en: ['Consistent release', 'Extended range', 'Improved shooting percentage'],
      ar: ['حركة تصويب ثابتة', 'مدى أوسع', 'رفع نسبة التصويبات الناجحة'],
    },
    forWho: {
      en: 'Players working on a repeatable shot from any position.',
      ar: 'للاعبين الذين يسعون إلى ثبات حركة التصويب من مختلف المواقع.',
    },
    curriculum: [
      {
        title: { en: 'Base & Balance', ar: 'القاعدة والتوازن' },
        lessons: {
          en: ['Stance & alignment', 'Footwork into the shot'],
          ar: ['الوقفة والمحاذاة', 'حركة القدمين قبل التصويب'],
        },
      },
      {
        title: { en: 'Release', ar: 'حركة التصويب' },
        lessons: {
          en: ['Hand placement', 'One-motion release', 'Follow-through'],
          ar: ['وضع اليد', 'التصويب بحركة واحدة', 'متابعة حركة اليد'],
        },
      },
      {
        title: { en: 'Range & Application', ar: 'المدى والتطبيق' },
        lessons: {
          en: ['Extending range', 'Off-the-catch', 'Off-the-dribble'],
          ar: ['توسيع المدى', 'التصويب بعد الاستلام', 'التصويب بعد المحاورة'],
        },
      },
    ],
    includedResources: {
      en: ['Form checklist', 'Shot-tracking sheet', 'Program access'],
      ar: ['قائمة مراجعة أسلوب التصويب', 'سجلّ التصويبات', 'الوصول إلى البرنامج'],
    },
    deliveryType: { en: 'On-demand video and PDF', ar: 'فيديو عند الطلب وملف PDF' },
    coach: null,
    related: ['ot01', 'ot03'],
  },
  {
    id: 'ot03',
    slug: 'finishing-package',
    available: true,
    category: 'finishing',
    title: { en: 'LHA Finish', ar: 'برنامج LHA Finish' },
    description: {
      en: 'Practice finishing with either hand over four weeks. Work on footwork, angles, balance through contact, floaters and decisions at the rim.',
      ar: 'تدرّب على الإنهاء بكلتا اليدين على مدى أربعة أسابيع. طوّر حركة القدمين واختيار الزوايا والتوازن تحت الاحتكاك والتصويبات العائمة واتخاذ القرار قرب السلة.',
    },
    marketingCaption: {
      en: 'Use angles, footwork and touch to finish through contact at the rim.',
      ar: 'استفد من الزوايا وحركة القدمين ودقة اللمسة للإنهاء تحت الاحتكاك قرب السلة.',
    },
    coverImage: '/images/training/finishing.webp',
    trailerUrl: '',
    price: 20,
    level: { en: 'Intermediate', ar: 'متوسط' },
    recommendedAge: { en: 'Ages 13+', ar: '13 سنة فأكثر' },
    duration: { en: '4 weeks', ar: '4 أسابيع' },
    sessions: 16,
    equipment: { en: ['Basketball', 'Hoop'], ar: ['كرة سلة', 'سلة'] },
    outcomes: {
      en: ['Finish through contact', 'Ambidextrous layups', 'Advanced touch'],
      ar: ['الإنهاء تحت الاحتكاك', 'التصويب السلمي بكلتا اليدين', 'دقة اللمسة'],
    },
    forWho: {
      en: 'Players who drive to the basket and want to finish more consistently.',
      ar: 'للاعبين الذين يخترقون الدفاع ويريدون تحسين دقة الإنهاء قرب السلة.',
    },
    curriculum: [
      {
        title: { en: 'Layup Library', ar: 'تمارين الإنهاء حول السلة' },
        lessons: {
          en: ['Euro & reverse', 'Floaters', 'Contact layups'],
          ar: ['خطوة اليورو والتصويب العكسي', 'التصويبة العائمة', 'التصويب السلمي تحت الاحتكاك'],
        },
      },
      {
        title: { en: 'Finishing Under Pressure', ar: 'الإنهاء تحت الضغط' },
        lessons: { en: ['Angles', 'Absorbing contact'], ar: ['الزوايا', 'امتصاص الاحتكاك'] },
      },
    ],
    includedResources: {
      en: ['Finishing checklist', 'Program access'],
      ar: ['قائمة مراجعة مهارات الإنهاء', 'الوصول إلى البرنامج'],
    },
    deliveryType: { en: 'On-demand video', ar: 'فيديو عند الطلب' },
    coach: null,
    related: ['ot02', 'ot04'],
  },
  {
    id: 'ot04',
    slug: 'footwork-fundamentals',
    available: true,
    category: 'footwork',
    title: { en: 'LHA Footwork', ar: 'برنامج LHA Footwork' },
    description: {
      en: 'Four weeks of pivots, jab steps, stops and starts. Practice creating space before the dribble, on drives and as you move into your shot.',
      ar: 'تدرّب لأربعة أسابيع على الارتكاز والخطوات الخادعة والتوقف والانطلاق. تعلّم كيف تصنع مساحة قبل المحاورة وأثناء الاختراق والاستعداد للتصويب.',
    },
    marketingCaption: {
      en: 'Create space for a drive or a shot with sharper footwork.',
      ar: 'اصنع مساحة للاختراق أو التصويب بحركة قدمين أدق.',
    },
    coverImage: '/images/training/footwork.webp',
    trailerUrl: '',
    price: 20,
    level: { en: 'All levels', ar: 'جميع المستويات' },
    recommendedAge: { en: 'Ages 12+', ar: '12 سنة فأكثر' },
    duration: { en: '4 weeks', ar: '4 أسابيع' },
    sessions: 12,
    equipment: { en: ['Basketball'], ar: ['كرة سلة'] },
    outcomes: {
      en: ['Balanced footwork', 'Cleaner moves', 'More space'],
      ar: ['توازن حركة القدمين', 'حركات أدق', 'مساحة أكبر'],
    },
    forWho: {
      en: 'Players developing a balanced foundation for their offensive moves.',
      ar: 'للاعبين الذين يتدرّبون على التوازن في الحركات الهجومية.',
    },
    curriculum: [
      {
        title: { en: 'Pivots & Triple Threat', ar: 'الارتكاز والتهديد الثلاثي' },
        lessons: {
          en: ['Front & reverse pivot', 'Jab series'],
          ar: ['ارتكاز أمامي وعكسي', 'سلسلة الخطوات الخادعة'],
        },
      },
    ],
    includedResources: {
      en: ['Footwork drills PDF', 'Program access'],
      ar: ['تمارين حركة القدمين بصيغة PDF', 'الوصول إلى البرنامج'],
    },
    deliveryType: { en: 'On-demand video and PDF', ar: 'فيديو عند الطلب وملف PDF' },
    coach: null,
    related: ['ot01', 'ot03'],
  },
  {
    id: 'ot05',
    slug: 'basketball-iq',
    available: true,
    category: 'basketball-iq',
    title: { en: 'LHA Vision', ar: 'برنامج LHA Vision' },
    description: {
      en: 'Build your basketball IQ through film study. Practice spacing, pick-and-roll reads, decisions in transition and defensive positioning.',
      ar: 'طوّر ذكاءك في كرة السلة بتحليل لقطات المباريات. تدرّب على توزيع المساحات وقراءة البيك آند رول واتخاذ القرار في التحوّل والتمركز الدفاعي.',
    },
    marketingCaption: {
      en: 'Read the defense and make better decisions with and without the ball.',
      ar: 'اقرأ الدفاع وحسّن قراراتك بالكرة ومن دونها.',
    },
    coverImage: '/images/training/basketball-iq.webp',
    trailerUrl: '',
    price: 30,
    level: { en: 'Intermediate and above', ar: 'متوسط فأعلى' },
    recommendedAge: { en: 'Ages 13+', ar: '13 سنة فأكثر' },
    duration: { en: '4 weeks', ar: '4 أسابيع' },
    sessions: 14,
    equipment: {
      en: ['None — film & concepts'],
      ar: ['لا تحتاج إلى معدات. يعتمد التدريب على تحليل الفيديو.'],
    },
    outcomes: {
      en: ['Better decisions', 'Read defenses', 'Play off-ball'],
      ar: ['قرارات أفضل', 'قراءة الدفاع', 'اللعب من دون كرة'],
    },
    forWho: {
      en: 'Players who want to understand how plays develop on the court.',
      ar: 'للاعبين الذين يريدون فهم تطوّر اللعب وقراءة تحركات الفريقين.',
    },
    curriculum: [
      {
        title: { en: 'Spacing & Reads', ar: 'التمركز وقراءة اللعب' },
        lessons: {
          en: ['Court spacing', 'Reading help', 'PnR reads'],
          ar: ['توزيع المساحات في الملعب', 'قراءة المساندة الدفاعية', 'قراءة البيك آند رول'],
        },
      },
    ],
    includedResources: {
      en: ['Concept guide', 'Program access'],
      ar: ['دليل المفاهيم', 'الوصول إلى البرنامج'],
    },
    deliveryType: { en: 'On-demand video', ar: 'فيديو عند الطلب' },
    coach: null,
    related: ['ot02', 'ot06'],
  },
  {
    id: 'ot06',
    slug: 'strength-and-conditioning',
    available: false,
    featured: true,
    category: 'strength-conditioning',
    title: { en: 'LHA Engine', ar: 'برنامج LHA Engine' },
    description: {
      en: 'The strength and conditioning program is in preparation. Planned training blocks cover strength, speed, power, mobility and recovery.',
      ar: 'نعمل على إعداد برنامج للقوة واللياقة يشمل مراحل متدرّجة لتطوير القوة والسرعة والقوة الانفجارية ومرونة الحركة، إلى جانب الاستشفاء.',
    },
    marketingCaption: {
      en: 'Build a foundation for explosive movement with strength and conditioning work.',
      ar: 'استعد للحركات الانفجارية بتمارين القوة واللياقة البدنية.',
    },
    coverImage: '/images/training/strength.webp',
    trailerUrl: '',
    price: 44,
    compareAt: 60,
    level: { en: 'All levels', ar: 'جميع المستويات' },
    recommendedAge: { en: 'Ages 14+', ar: '14 سنة فأكثر' },
    duration: { en: '8 weeks', ar: '8 أسابيع' },
    sessions: 32,
    equipment: {
      en: ['Optional dumbbells / bands'],
      ar: ['أثقال يدوية أو أشرطة مقاومة (اختيارية)'],
    },
    outcomes: {
      en: ['Explosive movement', 'Strength and speed', 'Injury prevention'],
      ar: ['الحركة الانفجارية', 'القوة والسرعة', 'الحد من خطر الإصابة'],
    },
    forWho: {
      en: 'Athletes building a base of strength and conditioning.',
      ar: 'للرياضيين الذين يريدون بناء أساس من القوة واللياقة البدنية.',
    },
    curriculum: [
      {
        title: { en: 'Foundation Phase', ar: 'مرحلة التأسيس' },
        lessons: { en: ['Movement prep', 'Base strength'], ar: ['تهيئة الحركة', 'قوة أساسية'] },
      },
      {
        title: { en: 'Power Phase', ar: 'مرحلة القوة' },
        lessons: {
          en: ['Jump training', 'Speed & agility'],
          ar: ['تدريب القفز', 'السرعة والرشاقة'],
        },
      },
    ],
    includedResources: {
      en: ['8-week plan PDF', 'Home & gym tracks', 'Program access'],
      ar: ['خطة 8 أسابيع بصيغة PDF', 'مساران للمنزل والصالة الرياضية', 'الوصول إلى البرنامج'],
    },
    deliveryType: { en: 'On-demand video and PDF', ar: 'فيديو عند الطلب وملف PDF' },
    coach: null,
    related: ['ot01', 'ot02'],
  },
];

// Optional filter categories for the Online Training page.
export const trainingCategories = [
  { slug: 'ball-handling', name: { en: 'Ball Handling', ar: 'التحكم بالكرة' } },
  { slug: 'shooting', name: { en: 'Shooting', ar: 'التصويب' } },
  { slug: 'finishing', name: { en: 'Finishing', ar: 'الإنهاء' } },
  { slug: 'footwork', name: { en: 'Footwork', ar: 'حركة القدمين' } },
  { slug: 'basketball-iq', name: { en: 'Basketball IQ', ar: 'ذكاء كرة السلة' } },
  { slug: 'strength-conditioning', name: { en: 'Strength & Conditioning', ar: 'القوة واللياقة' } },
];

export const getTraining = (slug) =>
  suppliedTrainingPrograms.find((t) => t.slug === slug) ||
  onlineTraining.find((t) => t.slug === slug);
export const featuredTraining = () => onlineTraining.filter((t) => t.featured);
export const relatedTraining = (program, limit = 3) =>
  (program?.related || [])
    .map((s) => onlineTraining.find((t) => t.id === s))
    .filter(Boolean)
    .slice(0, limit);

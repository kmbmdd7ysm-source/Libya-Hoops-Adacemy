// ============================================================================
// ACADEMY PROGRAMS (in-person)  —  EDITABLE DEMO DATA.
// Set `enabled: false` to hide a program without deleting it.
// Set `price: null` + `inquiryOnly: true` for "contact for pricing".
// `coach` is a coach slug (see coaches.js) or null.
// ============================================================================

export const programs = [
  {
    id: 'pr01',
    slug: 'youth-development',
    enabled: true,
    featured: true,
    name: { en: 'LHA Start', ar: 'برنامج LHA Start' },
    summary: {
      en: 'First steps in dribbling, passing and finishing at the rim.',
      ar: 'أول خطوات المحاورة والتمرير والتصويب من تحت السلّة.',
    },
    description: {
      en: 'Young players learn to move with the ball, then put their passing and layups to work in small groups.',
      ar: 'يتعلّم الناشئون التحرّك بالكرة ثم يتدرّبون على التمرير والتصويب السلمي في مجموعات صغيرة.',
    },
    image: '/images/programs/youth-development.webp',
    ages: { en: 'Ages 6–11', ar: 'الأعمار 6–11' },
    level: { en: 'Beginner', ar: 'مبتدئ' },
    schedule: { en: 'Schedule announced per term', ar: 'يُعلن الجدول كل فصل' },
    location: { en: 'Academy court', ar: 'ملعب الأكاديمية' },
    objectives: {
      en: [
        'Develop coordination & motor skills',
        'Learn basic rules & positions',
        'Build teamwork & discipline',
      ],
      ar: [
        'تطوير التناسق والمهارات الحركية',
        'تعلّم القواعد والمراكز الأساسية',
        'بناء العمل الجماعي والانضباط',
      ],
    },
    skills: {
      en: ['Dribbling basics', 'Passing', 'Layups', 'Defensive stance'],
      ar: ['أساسيات المحاورة', 'التمرير', 'التصويب السلمي', 'وضعية الدفاع'],
    },
    included: {
      en: ['Certified youth coaching', 'Small-group ratios', 'Progress feedback'],
      ar: ['تدريب معتمد للناشئين', 'مجموعات صغيرة', 'تقييم للتقدم'],
    },
    coach: null,
    price: null,
    inquiryOnly: true,
    related: ['pr02', 'pr04'],
  },
  {
    id: 'pr02',
    slug: 'player-development',
    enabled: true,
    featured: true,
    name: { en: 'LHA Next', ar: 'برنامج LHA Next' },
    summary: {
      en: 'Handle the ball under pressure and read the next pass.',
      ar: 'التحكّم بالكرة تحت الضغط وقراءة التمريرة التالية.',
    },
    description: {
      en: 'Sessions connect footwork, finishing and shooting. Video feedback helps each player see what to work on next.',
      ar: 'تربط الحصّة بين حركة القدمين والإنهاء والتصويب. وتساعد مراجعة الفيديو كل لاعب على تحديد ما يحتاج إلى تطويره في التمرين التالي.',
    },
    image: '/images/programs/player-development.webp',
    ages: { en: 'Ages 12–17', ar: 'الأعمار 12–17' },
    level: { en: 'Intermediate', ar: 'متوسط' },
    schedule: { en: 'Schedule announced per term', ar: 'يُعلن الجدول كل فصل' },
    location: { en: 'Academy court', ar: 'ملعب الأكاديمية' },
    objectives: {
      en: ['Expand scoring range', 'Improve handling under pressure', 'Sharpen court awareness'],
      ar: ['توسيع مدى التسجيل', 'تحسين التحكم تحت الضغط', 'زيادة الوعي بالملعب'],
    },
    skills: {
      en: ['Advanced dribbling', 'Finishing', 'Shooting mechanics', 'Reads & spacing'],
      ar: ['محاورة متقدمة', 'الإنهاء', 'أسلوب التصويب', 'القراءة والتموضع'],
    },
    included: {
      en: ['Skill assessments', 'Video feedback', 'Individual development notes'],
      ar: ['تقييمات المهارة', 'ملاحظات بالفيديو', 'ملاحظات تطوير فردية'],
    },
    coach: null,
    price: null,
    inquiryOnly: true,
    related: ['pr03', 'pr08'],
  },
  {
    id: 'pr03',
    slug: 'elite-player-development',
    enabled: true,
    featured: true,
    name: { en: 'LHA Apex', ar: 'برنامج LHA Apex' },
    summary: {
      en: 'Position-specific work for players competing at a high level.',
      ar: 'تدريب حسب المركز للاعبين المنافسين على مستوى متقدّم.',
    },
    description: {
      en: 'Individual plans pair strength work with competitive possessions where players make decisions at game speed.',
      ar: 'تجمع الخطة الفردية بين تمارين القوة وهجمات تنافسية يتّخذ فيها اللاعب قراره بسرعة المباراة.',
    },
    image: '/images/programs/elite-development.webp',
    ages: { en: 'Ages 15+', ar: 'الأعمار 15+' },
    level: { en: 'Advanced', ar: 'متقدم' },
    schedule: { en: 'By selection & assessment', ar: 'بالاختيار والتقييم' },
    location: { en: 'Academy court & performance area', ar: 'ملعب الأكاديمية ومنطقة الأداء' },
    objectives: {
      en: ['Position-specific mastery', 'Athletic performance gains', 'Compete at higher tempo'],
      ar: ['إتقان خاص بالمركز', 'تحسين الأداء البدني', 'المنافسة بإيقاع أعلى'],
    },
    skills: {
      en: ['Position skills', 'Strength & power', 'Live reads', 'Game situations'],
      ar: [
        'مهارات المركز',
        'القوة والقدرة الانفجارية',
        'قراءة اللعب أثناء المباراة',
        'مواقف المباراة',
      ],
    },
    included: {
      en: ['Individual plan', 'Performance tracking', 'Competitive reps'],
      ar: ['خطة فردية', 'متابعة الأداء', 'تكرارات تنافسية'],
    },
    coach: null,
    price: null,
    inquiryOnly: true,
    related: ['pr02', 'pr11'],
  },
  {
    id: 'pr04',
    slug: 'private-training',
    enabled: true,
    name: { en: 'LHA 1:1', ar: 'تدريب LHA 1:1' },
    summary: {
      en: 'One player. One coach. A session built around your game.',
      ar: 'لاعب واحد. مدرّب واحد. حصّة مصمّمة لتطوير مهاراتك.',
    },
    description: {
      en: 'Pick the part of your game that needs attention. The coach builds the session around it, whether that is your handle or your shot.',
      ar: 'اختر المهارة التي تريد تطويرها، مثل التحكّم بالكرة أو التصويب، ليصمّم المدرّب الحصّة حولها.',
    },
    image: '/images/programs/private-training.webp',
    ages: { en: 'All ages', ar: 'جميع الأعمار' },
    level: { en: 'All levels', ar: 'جميع المستويات' },
    schedule: { en: 'Flexible booking', ar: 'حجز مرن' },
    location: { en: 'Academy court', ar: 'ملعب الأكاديمية' },
    objectives: {
      en: ['Target specific weaknesses', 'Accelerate individual growth'],
      ar: ['استهداف نقاط ضعف محددة', 'تسريع التطور الفردي'],
    },
    skills: {
      en: ['Fully customised', 'Skill of your choice'],
      ar: ['مخصص بالكامل', 'المهارة التي تختارها'],
    },
    included: { en: ['1-on-1 coaching', 'Personalised plan'], ar: ['تدريب فردي', 'خطة شخصية'] },
    coach: null,
    price: null,
    inquiryOnly: true,
    related: ['pr05', 'pr02'],
  },
  {
    id: 'pr05',
    slug: 'small-group-training',
    enabled: true,
    name: { en: 'LHA Unit', ar: 'تدريب مجموعات LHA Unit' },
    summary: {
      en: 'Skill work and competitive reps for two to four players.',
      ar: 'تمارين مهارة ومواجهات بين لاعبين إلى أربعة.',
    },
    description: {
      en: 'Train alongside friends or teammates. Small-group drills give everyone time on the ball and an opponent to read.',
      ar: 'تمرّن مع أصدقائك أو زملائك في الفريق. تتيح المجموعة الصغيرة لكل لاعب وقتاً للتحكّم بالكرة وقراءة حركة الخصم.',
    },
    image: '/images/programs/small-group.webp',
    ages: { en: 'All ages', ar: 'جميع الأعمار' },
    level: { en: 'All levels', ar: 'جميع المستويات' },
    schedule: { en: 'Flexible booking', ar: 'حجز مرن' },
    location: { en: 'Academy court', ar: 'ملعب الأكاديمية' },
    objectives: {
      en: ['Competitive skill reps', 'Shared accountability'],
      ar: ['تكرارات تنافسية', 'مسؤولية مشتركة'],
    },
    skills: {
      en: ['Skill circuits', 'Competitive drills'],
      ar: ['دوائر مهارية', 'تمارين تنافسية'],
    },
    included: {
      en: ['Small training groups', 'Structured plan'],
      ar: ['مجموعات صغيرة', 'خطة منظمة'],
    },
    coach: null,
    price: null,
    inquiryOnly: true,
    related: ['pr04', 'pr06'],
  },
  {
    id: 'pr06',
    slug: 'team-training',
    enabled: true,
    name: { en: 'LHA Team', ar: 'تدريب الفرق LHA Team' },
    summary: {
      en: 'On-court sessions for clubs, schools and team rosters.',
      ar: 'حصص في الملعب للأندية والمدارس والفرق.',
    },
    description: {
      en: 'The academy works with your coach on offensive sets, defensive coverage and conditioning for the whole team.',
      ar: 'تعمل الأكاديمية مع مدرّب الفريق على التحرّكات الهجومية والتغطية الدفاعية والإعداد البدني للمجموعة.',
    },
    image: '/images/programs/team-training.webp',
    ages: { en: 'Team-based', ar: 'حسب الفريق' },
    level: { en: 'All levels', ar: 'جميع المستويات' },
    schedule: { en: 'Arranged with your club', ar: 'يُنسّق مع ناديك' },
    location: { en: 'Academy or your venue', ar: 'الأكاديمية أو ملعبكم' },
    objectives: {
      en: ['Team concepts', 'Cohesion & culture'],
      ar: ['مفاهيم الفريق', 'الانسجام والثقافة'],
    },
    skills: {
      en: ['Offense/defense systems', 'Conditioning'],
      ar: ['أنظمة الهجوم والدفاع', 'اللياقة'],
    },
    included: { en: ['Team plan', 'Coach coordination'], ar: ['خطة الفريق', 'تنسيق مع المدرب'] },
    coach: null,
    price: null,
    inquiryOnly: true,
    related: ['pr05'],
  },
  {
    id: 'pr07',
    slug: 'shooting-lab',
    enabled: true,
    name: { en: 'LHA Shot Lab', ar: 'مختبر LHA Shot Lab' },
    summary: {
      en: 'Build a repeatable release off the catch and off the dribble.',
      ar: 'تثبيت حركة التصويب بعد الاستلام وبعد المحاورة.',
    },
    description: {
      en: 'Work begins with form shooting. Repeated attempts and feedback help you carry the same release farther from the basket.',
      ar: 'يبدأ التدريب من قرب السلّة لضبط حركة اليد. يساعدك التكرار وتوجيه المدرّب على الحفاظ على حركة التصويب نفسها من مسافات أبعد.',
    },
    image: '/images/programs/shooting-lab.webp',
    ages: { en: 'Ages 12+', ar: 'الأعمار 12+' },
    level: { en: 'All levels', ar: 'جميع المستويات' },
    schedule: { en: 'Scheduled blocks', ar: 'فترات مجدولة' },
    location: { en: 'Academy court', ar: 'ملعب الأكاديمية' },
    objectives: {
      en: ['Cleaner mechanics', 'Extend range', 'Raise consistency'],
      ar: ['تحسين أسلوب التصويب', 'توسيع المدى', 'رفع الثبات'],
    },
    skills: {
      en: ['Form shooting', 'Off-the-dribble', 'Catch-and-shoot'],
      ar: ['أساسيات حركة التصويب', 'التصويب بعد المحاورة', 'التصويب بعد الاستلام'],
    },
    included: {
      en: ['Shot tracking', 'Mechanics feedback'],
      ar: ['متابعة التصويبات', 'ملاحظات على حركة التصويب'],
    },
    coach: null,
    price: null,
    inquiryOnly: true,
    related: ['pr08', 'pr02'],
  },
  {
    id: 'pr08',
    slug: 'guard-development',
    enabled: true,
    name: { en: 'LHA Guard Lab', ar: 'برنامج LHA Guard Lab' },
    summary: {
      en: 'Create space and read the defense out of a pick-and-roll.',
      ar: 'خلق مساحة وقراءة الدفاع في البيك أند رول.',
    },
    description: {
      en: 'Guards work on the dribble that creates separation and the pass that follows when the defense shifts.',
      ar: 'يتدرّب صانع اللعب على خلق مساحة بالمحاورة واختيار التمريرة المناسبة عند تحرّك الدفاع.',
    },
    image: '/images/programs/guard-development.webp',
    ages: { en: 'Ages 13+', ar: 'الأعمار 13+' },
    level: { en: 'Intermediate+', ar: 'متوسط فأعلى' },
    schedule: { en: 'Scheduled blocks', ar: 'فترات مجدولة' },
    location: { en: 'Academy court', ar: 'ملعب الأكاديمية' },
    objectives: {
      en: ['Elite handle', 'PnR mastery', 'Playmaking'],
      ar: ['تحكم متقدم', 'إتقان الحجب والدوران', 'صناعة اللعب'],
    },
    skills: {
      en: ['Ball-handling', 'Creating space', 'Reads & passing'],
      ar: ['التحكم بالكرة', 'خلق المساحة', 'القراءة والتمرير'],
    },
    included: {
      en: ['Guard drills', 'Decision training'],
      ar: ['تمارين صنّاع اللعب', 'تمارين اتخاذ القرار'],
    },
    coach: null,
    price: null,
    inquiryOnly: true,
    related: ['pr07', 'pr02'],
  },
  {
    id: 'pr09',
    slug: 'big-man-development',
    enabled: true,
    name: { en: 'LHA Post Lab', ar: 'برنامج LHA Post Lab' },
    summary: {
      en: 'Footwork in the post, finishing through contact and protecting the rim.',
      ar: 'حركة القدمين تحت السلّة والإنهاء تحت الاحتكاك وحماية السلة.',
    },
    description: {
      en: 'Forwards and centers work on screens, rebounds and finishes from the paint.',
      ar: 'يتدرّب لاعبو الارتكاز والأجنحة على الحواجز والمتابعات وإنهاء الهجمة من داخل المنطقة.',
    },
    image: '/images/programs/big-man.webp',
    ages: { en: 'Ages 13+', ar: 'الأعمار 13+' },
    level: { en: 'Intermediate+', ar: 'متوسط فأعلى' },
    schedule: { en: 'Scheduled blocks', ar: 'فترات مجدولة' },
    location: { en: 'Academy court', ar: 'ملعب الأكاديمية' },
    objectives: {
      en: ['Post footwork', 'Finish through contact', 'Protect the rim'],
      ar: ['حركة القدمين', 'الإنهاء تحت الاحتكاك', 'حماية السلة'],
    },
    skills: {
      en: ['Post moves', 'Rebounding', 'Screening', 'Rim protection'],
      ar: ['حركات المنطقة', 'المتابعات', 'الحجب', 'حماية السلة'],
    },
    included: {
      en: ['Interior drills', 'Contact finishing'],
      ar: ['تمارين داخل المنطقة', 'الإنهاء تحت الاحتكاك'],
    },
    coach: null,
    price: null,
    inquiryOnly: true,
    related: ['pr03'],
  },
  {
    id: 'pr10',
    slug: 'athletic-performance',
    enabled: true,
    name: { en: 'LHA Athlete', ar: 'برنامج LHA Athlete' },
    summary: {
      en: 'Accelerate, stop and jump with control.',
      ar: 'التسارع والتوقّف والارتقاء بتحكّم.',
    },
    description: {
      en: 'Strength and agility sessions focus on how players change speed, change direction and leave the floor.',
      ar: 'تركّز تمارين القوة والرشاقة على تغيير السرعة والاتجاه والارتقاء عن الأرض.',
    },
    image: '/images/programs/athletic-performance.webp',
    ages: { en: 'Ages 13+', ar: 'الأعمار 13+' },
    level: { en: 'All levels', ar: 'جميع المستويات' },
    schedule: { en: 'Scheduled blocks', ar: 'فترات مجدولة' },
    location: { en: 'Performance area', ar: 'منطقة الأداء' },
    objectives: {
      en: ['Improve speed & power', 'Raise vertical', 'Move more efficiently'],
      ar: ['تحسين السرعة والقوة', 'زيادة ارتفاع القفزة', 'حركة أكثر كفاءة'],
    },
    skills: {
      en: ['Strength', 'Speed & agility', 'Jump mechanics'],
      ar: ['القوة', 'السرعة والرشاقة', 'أسلوب القفز'],
    },
    included: { en: ['Performance plan', 'Movement coaching'], ar: ['خطة أداء', 'تدريب الحركة'] },
    coach: null,
    price: null,
    inquiryOnly: true,
    related: ['pr03'],
  },
  {
    id: 'pr11',
    slug: 'seasonal-academy-membership',
    enabled: true,
    name: { en: 'LHA Season', ar: 'عضوية LHA Season' },
    summary: {
      en: 'A full season of skill work and regular assessment.',
      ar: 'موسم كامل من التدريب على المهارات والتقييم المنتظم.',
    },
    description: {
      en: 'Season membership combines skills, physical preparation and competition, with ongoing feedback on your progress.',
      ar: 'تجمع العضوية الموسمية بين المهارات والإعداد البدني والمنافسة، مع ملاحظات مستمرّة على تطوّر اللاعب.',
    },
    image: '/images/programs/membership.webp',
    ages: { en: 'All ages', ar: 'جميع الأعمار' },
    level: { en: 'All levels', ar: 'جميع المستويات' },
    schedule: { en: 'Full term', ar: 'فصل كامل' },
    location: { en: 'Academy court', ar: 'ملعب الأكاديمية' },
    objectives: {
      en: ['Consistent long-term growth', 'Full development pathway'],
      ar: ['نمو طويل الأمد', 'مسار تطوير كامل'],
    },
    skills: {
      en: ['All-round development', 'Regular assessment'],
      ar: ['تطوير شامل', 'تقييم دوري'],
    },
    included: {
      en: ['Priority scheduling', 'Ongoing feedback', 'Member benefits'],
      ar: ['أولوية في الجدولة', 'ملاحظات مستمرة', 'مزايا الأعضاء'],
    },
    coach: null,
    price: null,
    inquiryOnly: true,
    related: ['pr03', 'pr02'],
  },
  {
    id: 'pr12',
    slug: 'camps-and-clinics',
    enabled: true,
    name: { en: 'LHA Camps', ar: 'معسكرات LHA' },
    summary: {
      en: 'Multi-day camps and clinics focused on a specific skill.',
      ar: 'معسكرات تمتدّ لعدة أيام وحصص تركّز على مهارة واحدة.',
    },
    description: {
      en: 'Camps combine skill sessions with competition. Confirmed dates and venues appear on the events page.',
      ar: 'تجمع المعسكرات بين تمارين المهارة والمنافسة. تُنشر المواعيد والملاعب المؤكّدة في صفحة الفعاليات.',
    },
    image: '/images/programs/camps.webp',
    ages: { en: 'All ages', ar: 'جميع الأعمار' },
    level: { en: 'All levels', ar: 'جميع المستويات' },
    schedule: { en: 'See Events for dates', ar: 'راجع الفعاليات للتواريخ' },
    location: { en: 'Academy court', ar: 'ملعب الأكاديمية' },
    objectives: {
      en: ['Concentrated development', 'Fun & competition'],
      ar: ['تطوير مكثف', 'متعة ومنافسة'],
    },
    skills: { en: ['Multi-skill', 'Competition'], ar: ['متعدد المهارات', 'منافسة'] },
    included: {
      en: ['Multi-day coaching', 'Camp activities'],
      ar: ['تدريب متعدد الأيام', 'أنشطة المعسكر'],
    },
    coach: null,
    price: null,
    inquiryOnly: true,
    related: ['pr01'],
  },
];

export const getProgram = (slug) => programs.find((p) => p.slug === slug && p.enabled);
export const enabledPrograms = () => programs.filter((p) => p.enabled);
export const featuredPrograms = () => programs.filter((p) => p.enabled && p.featured);
export const relatedPrograms = (program, limit = 3) =>
  (program?.related || [])
    .map((s) => programs.find((p) => p.id === s))
    .filter((p) => p && p.enabled)
    .slice(0, limit);

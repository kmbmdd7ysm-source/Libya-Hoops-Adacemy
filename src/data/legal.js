// ============================================================================
// LEGAL PAGES  —  EDITABLE TEMPLATE CONTENT.
// Review with a qualified professional before launch. Do not claim carrier,
// registration or partnership details that are not true.
// Each doc: { title, intro, sections:[{ h, p }] }  (all bilingual)
// ============================================================================

const S = (hEn, hAr, pEn, pAr) => ({ h: { en: hEn, ar: hAr }, p: { en: pEn, ar: pAr } });

export const legal = {
  'privacy-policy': {
    title: { en: 'Privacy Policy', ar: 'سياسة الخصوصية' },
    intro: {
      en: 'This policy explains what information Libya Hoops Academy collects, how it is used, and your choices.',
      ar: 'توضّح هذه السياسة المعلومات التي تجمعها أكاديمية ليبيا هوبس وكيفية استخدامها وخياراتك.',
    },
    sections: [
      S(
        'Information We Collect',
        'المعلومات التي نجمعها',
        'We collect information you provide directly — such as your name, email and message when you contact us or place an order — and limited technical data needed to operate the website.',
        'نجمع المعلومات التي تقدّمها مباشرة — مثل اسمك وبريدك ورسالتك عند التواصل معنا أو إجراء طلب — وبيانات تقنية محدودة لازمة لتشغيل الموقع.',
      ),
      S(
        'How We Use Information',
        'كيفية استخدام المعلومات',
        'We use your information to respond to inquiries, process and deliver orders and registrations, provide support, and improve our services.',
        'نستخدم معلوماتك للرد على الاستفسارات ومعالجة الطلبات والتسجيلات وتسليمها وتقديم الدعم وتحسين خدماتنا.',
      ),
      S(
        'Cookies & Analytics',
        'ملفات الارتباط والتحليلات',
        'Necessary storage keeps the website and your cart working. Optional analytics only runs after you grant consent in the cookie banner, and never before.',
        'يحافظ التخزين الضروري على عمل الموقع وسلتك. لا تعمل التحليلات الاختيارية إلا بعد منحك الموافقة في شريط ملفات الارتباط، ولا تعمل قبل ذلك أبداً.',
      ),
      S(
        'Payments',
        'المدفوعات',
        'Eligible orders in Libya can be paid in cash. We do not collect card details on this website.',
        'يمكن سداد الطلبات المؤهلة داخل ليبيا نقدًا. لا نجمع بيانات البطاقات على هذا الموقع.',
      ),
      S(
        'Your Rights',
        'حقوقك',
        'You may request access to, correction of, or deletion of your personal information by contacting us.',
        'يمكنك طلب الوصول إلى معلوماتك الشخصية أو تصحيحها أو حذفها بالتواصل معنا.',
      ),
      S(
        'Contact',
        'التواصل',
        'For any privacy question, please reach out through the contact page.',
        'لأي استفسار حول الخصوصية، يرجى التواصل عبر صفحة الاتصال.',
      ),
    ],
  },
  terms: {
    title: { en: 'Terms & Conditions', ar: 'الشروط والأحكام' },
    intro: {
      en: 'By using this website and our services you agree to the following terms.',
      ar: 'باستخدامك لهذا الموقع وخدماتنا فإنك توافق على الشروط التالية.',
    },
    sections: [
      S(
        'Use of the Website',
        'استخدام الموقع',
        'You agree to use the website lawfully and not to misuse, disrupt or attempt to gain unauthorised access to any part of it.',
        'توافق على استخدام الموقع بشكل قانوني وعدم إساءة استخدامه أو تعطيله أو محاولة الوصول غير المصرّح به إلى أي جزء منه.',
      ),
      S(
        'Orders & Pricing',
        'الطلبات والأسعار',
        'All orders are subject to acceptance and availability. Prices and product details may change and are confirmed at checkout.',
        'تخضع جميع الطلبات للقبول والتوفر. قد تتغيّر الأسعار وتفاصيل المنتجات وتُؤكَّد عند الدفع.',
      ),
      S(
        'Programs & Events',
        'البرامج والفعاليات',
        'Participation in programs and events is subject to eligibility, schedules, capacity and any stated requirements. Details are provided on each program or event page.',
        'تخضع المشاركة في البرامج والفعاليات للأهلية والجداول والسعة وأي متطلبات معلنة. التفاصيل متوفرة في كل صفحة برنامج أو فعالية.',
      ),
      S(
        'Intellectual Property',
        'الملكية الفكرية',
        'The LHA name, logo and website content are protected and may not be used without permission.',
        'اسم LHA وشعاره ومحتوى الموقع محميّة ولا يجوز استخدامها دون إذن.',
      ),
      S(
        'Limitation of Liability',
        'حدود المسؤولية',
        'The website and services are provided on an "as is" basis to the fullest extent permitted by law.',
        'يُقدَّم الموقع والخدمات "كما هي" إلى أقصى حد يسمح به القانون.',
      ),
    ],
  },
  cookies: {
    title: { en: 'Cookie Policy', ar: 'سياسة ملفات الارتباط' },
    intro: {
      en: 'This policy explains how Libya Hoops Academy uses cookies and local storage.',
      ar: 'توضّح هذه السياسة كيفية استخدام أكاديمية ليبيا هوبس لملفات الارتباط والتخزين المحلي.',
    },
    sections: [
      S(
        'Necessary Storage',
        'التخزين الضروري',
        'We use functional storage to remember your language and keep your shopping cart. This is always active and is required for the website to work.',
        'نستخدم التخزين الوظيفي لتذكّر لغتك والحفاظ على سلة التسوق. هذا مفعّل دائماً وضروري لعمل الموقع.',
      ),
      S(
        'Analytics (Optional)',
        'التحليلات (اختياري)',
        'With your consent, we use privacy-aware analytics to understand anonymous website usage. You can accept or reject this at any time.',
        'بموافقتك، نستخدم تحليلات تراعي الخصوصية لفهم استخدام الموقع بشكل مجهول. يمكنك القبول أو الرفض في أي وقت.',
      ),
      S(
        'Managing Preferences',
        'إدارة التفضيلات',
        'You can change your cookie preferences at any time using the "Change Cookie Preferences" button in the footer.',
        'يمكنك تغيير تفضيلات ملفات الارتباط في أي وقت عبر زر "تغيير تفضيلات ملفات الارتباط" في التذييل.',
      ),
    ],
  },
  'shipping-returns': {
    title: { en: 'Shipping & Returns', ar: 'الشحن والإرجاع' },
    intro: {
      en: 'Check delivery options for your order at checkout. Contact us for help with delivery or returns.',
      ar: 'راجع خيارات التوصيل لطلبك عند الدفع. تواصل معنا للاستفسار عن التوصيل أو الإرجاع.',
    },
    sections: [
      S(
        'Processing Time',
        'وقت المعالجة',
        'For an update on preparation or dispatch, contact us with your order number.',
        'للاستفسار عن وقت تجهيز الطلب أو إرساله، تواصل معنا واذكر رقم الطلب.',
      ),
      S(
        'Delivery',
        'التوصيل',
        'We deliver physical orders within Libya only. Select your delivery country at checkout to see the shipping cost.',
        'نوصّل المنتجات داخل ليبيا فقط. اختر بلد التوصيل عند إتمام الطلب لمعرفة الرسوم.',
      ),
      S(
        'Returns',
        'الإرجاع',
        'Contact us within 14 days of delivery to request a return. Include the order number and delivery date. Wait for our instructions before shipping it back. Keep the item unworn with its original tags. We will confirm eligibility. This policy does not limit your statutory rights.',
        'لطلب الإرجاع، تواصل معنا خلال 14 يومًا من استلام المنتج وأرسل رقم الطلب وتاريخ الاستلام. احتفظ بالمنتج دون استعمال وببطاقاته الأصلية. انتظر تأكيد الأهلية وتعليماتنا قبل إرساله. لا تحدّ هذه السياسة من حقوقك القانونية.',
      ),
      S(
        'Digital & Event Items',
        'العناصر الرقمية والفعاليات',
        'Digital training programs and event registrations may be non-refundable — please review the Refund Policy before purchase.',
        'قد تكون برامج التدريب الرقمية وتسجيلات الفعاليات غير قابلة للاسترداد — يرجى مراجعة سياسة الاسترداد قبل الشراء.',
      ),
    ],
  },
  'refund-policy': {
    title: { en: 'Refund Policy', ar: 'سياسة الاسترداد' },
    intro: {
      en: 'This policy describes when refunds may apply to purchases from Libya Hoops Academy.',
      ar: 'توضّح هذه السياسة متى قد ينطبق الاسترداد على المشتريات من أكاديمية ليبيا هوبس.',
    },
    sections: [
      S(
        'Physical Products',
        'المنتجات الفعلية',
        'Request a return within 14 days of delivery. After inspection, eligible items in original condition may be refunded to the original payment method. Your statutory rights are unaffected.',
        'اطلب إرجاع المنتج خلال 14 يومًا من استلامه. بعد الفحص، قد تُرد قيمة المنتجات المؤهلة المعادة بحالتها الأصلية إلى وسيلة الدفع الأصلية. تبقى حقوقك القانونية محفوظة.',
      ),
      S(
        'Digital Programs',
        'البرامج الرقمية',
        'Online training purchases may be non-refundable unless required by law. Contact us with questions about your order.',
        'قد تكون مشتريات التدريب عبر الإنترنت غير قابلة للاسترداد ما لم يقتضِ القانون خلاف ذلك. تواصل معنا للاستفسار عن طلبك.',
      ),
      S(
        'Events',
        'الفعاليات',
        'Event registration refunds depend on the event and how far in advance you cancel. Any specific event terms take priority.',
        'يعتمد استرداد تسجيل الفعاليات على الفعالية وموعد الإلغاء المسبق. تُقدَّم أي شروط خاصة بالفعالية.',
      ),
      S(
        'How to Request',
        'كيفية الطلب',
        'To request a refund, contact us with your order details and reason.',
        'لطلب الاسترداد، تواصل معنا مع تفاصيل طلبك والسبب.',
      ),
    ],
  },
};

export const getLegal = (key) => legal[key];

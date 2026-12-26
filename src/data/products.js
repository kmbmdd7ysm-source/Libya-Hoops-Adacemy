// ============================================================================
// PRODUCTS  —  EDITABLE DEMO DATA (replace with your real catalogue).
// ----------------------------------------------------------------------------
// HOW TO ADD A PRODUCT: copy one object below and edit its fields.
//   • Prices are numbers in SITE.currency (see config.js).
//   • `sizes` + `colors` are expanded automatically into `variants` with
//     per-variant inventory by the product() helper — you only set high-level
//     stock via `stockPerVariant` (or per-color via colors[].stock).
//   • Put photos in /public/images/products/  and reference them below.
//   • Availability ('in-stock' | 'sold-out') is derived from total stock.
// ============================================================================

import { canonicalVariantSku } from '../utils/variantSku.js';

const DEFAULT_CLOTHING_SIZES = ['XS', 'S', 'M', 'L', 'XL', 'XXL'];

// Reusable colour swatches (add your own — hex drives the on-page dot).
const C = {
  black: { key: 'black', name: { en: 'Black', ar: 'أسود' }, hex: '#111111' },
  white: { key: 'white', name: { en: 'White', ar: 'أبيض' }, hex: '#f5f5f5' },
  grey: { key: 'grey', name: { en: 'Grey', ar: 'رمادي' }, hex: '#9a9a9a' },
  red: { key: 'red', name: { en: 'Red', ar: 'أحمر' }, hex: '#e4002b' },
  beige: { key: 'beige', name: { en: 'Beige', ar: 'بيج' }, hex: '#d8d0c2' },
  cream: { key: 'cream', name: { en: 'Cream', ar: 'كريمي' }, hex: '#eee9dc' },
  camo: { key: 'camo', name: { en: 'Grey Camo', ar: 'تمويه رمادي' }, hex: '#6f7175' },
};

export const productColor = (key) => C[key];

// Factory: fills defaults + builds variants/inventory from sizes × colours.
function product(p) {
  const isPhysicalActive =
    (p.fulfillmentType || 'physical') === 'physical' && p.available !== false && !p.comingSoon;
  // Keep every declared size; only historically offered L/XL/XXL retain legacy fallback stock.
  // Other sizes remain unavailable until the authoritative inventory feed supplies quantities.
  const sizes = p.sizes || DEFAULT_CLOTHING_SIZES;
  const colors = p.colors || [C.black];
  const perVariant = p.stockPerVariant ?? 0;
  const launchStock = { L: 1, XL: 2, XXL: 3 };
  const variants = [];
  for (const color of colors) {
    for (const size of sizes) {
      variants.push({
        size,
        color: color.key,
        sku: canonicalVariantSku(`${p.sku}-${color.key.slice(0, 2).toUpperCase()}-${size}`),
        stock: isPhysicalActive ? (launchStock[size] ?? 0) : (color.stock ?? perVariant),
      });
    }
  }
  const stock = variants.reduce((s, v) => s + v.stock, 0);
  return {
    currency: 'USD',
    lowStockThreshold: 6,
    featured: false,
    newArrival: false,
    bestSeller: false,
    gallery: [],
    related: [],
    ...p,
    sizes,
    colors,
    variants,
    stock,
    availability: stock > 0 ? 'in-stock' : 'sold-out',
    image: p.image ?? null,
    hoverImage: p.hoverImage && p.hoverImage !== p.image ? p.hoverImage : null,
    socialImage: p.socialImage ?? p.image ?? null,
    mediaStatus: p.image ? 'supplied' : 'missing',
    alt: p.alt || {
      en: `${p.name.en} — Libya Hoops Academy`,
      ar: `${p.name.ar} — أكاديمية ليبيا هوبس`,
    },
    seoTitle: p.seoTitle || { en: `${p.name.en} | LHA Shop`, ar: `${p.name.ar} | متجر LHA` },
    seoDescription: p.seoDescription || p.description,
  };
}

export const products = [
  product({
    id: 'p014',
    slug: 'all-i-know-is-win-tee',
    sku: 'LHA-TEE-WIN',
    name: { en: 'LHA Win Tee', ar: 'LHA Win Tee' },
    description: {
      en: '“All I Know Is Win” across the front. Short sleeves and a plain back.',
      ar: 'عبارة «All I Know Is Win» على الصدر، مع أكمام قصيرة وظهر سادة.',
    },
    category: 'clothing',
    subcategory: 't-shirts',
    productType: 'T-Shirt',
    price: 20,
    colors: [
      { ...C.black, image: '/images/products/all-i-know-is-win-tee-black.webp' },
      { ...C.white, image: '/images/products/all-i-know-is-win-tee-white.webp' },
    ],
    stockPerVariant: 12,
    material: { en: 'Performance cotton blend', ar: 'مزيج قطني للأداء' },
    fit: { en: 'Regular athletic fit', ar: 'قصة رياضية عادية' },
    care: { en: 'Machine wash cold, wash inside out.', ar: 'يُغسل بارداً ومقلوباً.' },
    features: {
      en: ['LHA front print', 'Clean back', 'Short sleeves'],
      ar: ['طباعة LHA في الأمام', 'ظهر سادة', 'أكمام قصيرة'],
    },
    sizeGuide: 't-shirts',
    newArrival: true,
    image: '/images/products/all-i-know-is-win-tee-black.webp',
    related: ['p015', 'p016', 'p020'],
  }),
  product({
    id: 'p015',
    slug: 'hoops-for-troops-tee',
    sku: 'LHA-TEE-TROOPS',
    name: { en: 'LHA Troops Tee', ar: 'LHA Troops Tee' },
    description: {
      en: 'The Hoops for Troops print on a training tee with a plain back.',
      ar: 'تيشيرت تدريب بطبعة Hoops for Troops على الصدر وظهر سادة.',
    },
    category: 'clothing',
    subcategory: 't-shirts',
    productType: 'Performance T-Shirt',
    price: 20,
    colors: [
      { ...C.black, image: '/images/products/hoops-for-troops-tee-black.webp' },
      { ...C.grey, image: '/images/products/hoops-for-troops-tee-grey.webp' },
    ],
    stockPerVariant: 12,
    material: { en: 'Moisture-wicking performance knit', ar: 'نسيج أداء طارد للرطوبة' },
    fit: { en: 'Athletic fit', ar: 'قصة رياضية' },
    care: { en: 'Machine wash cold, do not iron print.', ar: 'يُغسل بارداً، ولا تُكوى الطباعة.' },
    features: {
      en: ['Hoops for Troops print', 'Dri-Fit hem detail', 'Clean back'],
      ar: ['تصميم Hoops for Troops', 'تفصيل Dri-Fit عند الحافة', 'ظهر سادة'],
    },
    sizeGuide: 't-shirts',
    newArrival: true,
    image: '/images/products/hoops-for-troops-tee-black.webp',
    related: ['p014', 'p016', 'p020'],
  }),
  product({
    id: 'p016',
    slug: 'hoopers-performance-tee',
    sku: 'LHA-TEE-HOOPERS',
    name: { en: 'LHA Hoopers Tee', ar: 'LHA Hoopers Tee' },
    description: {
      en: 'A training tee with the Hoopers badge, Dri-Fit detail and a woven label at the hem.',
      ar: 'تيشيرت تدريب بشارة هوبرز وتفصيل Dri-Fit وبطاقة منسوجة عند الحافة.',
    },
    category: 'clothing',
    subcategory: 't-shirts',
    productType: 'Performance T-Shirt',
    price: 20,
    colors: [
      { ...C.black, image: '/images/products/hoopers-performance-tee-black.webp' },
      { ...C.grey, image: '/images/products/hoopers-performance-tee-grey.webp' },
    ],
    stockPerVariant: 12,
    material: { en: 'Quick-dry performance polyester', ar: 'بوليستر أداء سريع الجفاف' },
    fit: { en: 'Athletic fit', ar: 'قصة رياضية' },
    care: { en: 'Machine wash cold, hang dry.', ar: 'يُغسل بارداً ويُجفف بالتعليق.' },
    features: {
      en: ['Hoopers badge', 'Dri-Fit detail', 'Woven lower label'],
      ar: ['تصميم شارة هوبرز', 'تفصيل Dri-Fit', 'ملصق سفلي منسوج'],
    },
    sizeGuide: 't-shirts',
    newArrival: true,
    image: '/images/products/hoopers-performance-tee-black.webp',
    related: ['p017', 'p018', 'p015'],
  }),
  product({
    id: 'p017',
    slug: 'hoopers-long-sleeve-performance',
    sku: 'LHA-LS-HOOPERS',
    name: { en: 'LHA Hoopers Long Sleeve', ar: 'LHA Hoopers Long Sleeve' },
    description: {
      en: 'A long-sleeve training top with the Hoopers badge.',
      ar: 'قميص تدريب بأكمام طويلة وشارة Hoopers.',
    },
    category: 'clothing',
    subcategory: 'tops',
    productType: 'Long Sleeve Performance Top',
    price: 22,
    colors: [
      { ...C.grey, image: '/images/products/hoopers-long-sleeve-performance-grey.webp' },
      { ...C.black, image: '/images/products/hoopers-long-sleeve-performance-black.webp' },
    ],
    stockPerVariant: 10,
    material: { en: 'Quick-dry stretch performance knit', ar: 'نسيج أداء مرن سريع الجفاف' },
    fit: { en: 'Athletic fit', ar: 'قصة رياضية' },
    care: { en: 'Machine wash cold, hang dry.', ar: 'يُغسل بارداً ويُجفف بالتعليق.' },
    features: {
      en: ['Long sleeves', 'Hoopers badge', 'Dri-Fit detail'],
      ar: ['أكمام طويلة', 'تصميم شارة هوبرز', 'تفصيل Dri-Fit'],
    },
    sizeGuide: 'tops',
    newArrival: true,
    image: '/images/products/hoopers-long-sleeve-performance-grey.webp',
    related: ['p016', 'p019', 'p015'],
  }),
  product({
    id: 'p018',
    slug: 'lha-performance-shorts',
    sku: 'LHA-SHT-PERF',
    name: { en: 'LHA Court Shorts', ar: 'LHA Court Shorts' },
    description: {
      en: 'Black court shorts with an elastic waist and the LHA mark in white.',
      ar: 'شورت ملعب أسود بخصر مطاطي وشعار LHA بالأبيض.',
    },
    category: 'clothing',
    subcategory: 'shorts',
    productType: 'Performance Shorts',
    price: 17,
    colors: [{ ...C.black, image: '/images/products/lha-performance-shorts-black.webp' }],
    stockPerVariant: 12,
    material: { en: 'Quick-dry performance polyester', ar: 'بوليستر أداء سريع الجفاف' },
    fit: { en: 'Regular basketball fit', ar: 'قصة كرة سلة عادية' },
    care: { en: 'Machine wash cold, hang dry.', ar: 'يُغسل بارداً ويُجفف بالتعليق.' },
    features: {
      en: ['Elastic waistband', 'LHA logo', 'Clean back'],
      ar: ['خصر مطاطي', 'شعار LHA', 'ظهر سادة'],
    },
    sizeGuide: 'shorts',
    newArrival: true,
    image: '/images/products/lha-performance-shorts-black.webp',
    related: ['p016', 'p019', 'p029'],
  }),
  product({
    id: 'p019',
    slug: 'lha-logo-performance-tee',
    sku: 'LHA-TEE-LOGO',
    name: { en: 'LHA Icon Tee', ar: 'LHA Icon Tee' },
    description: {
      en: 'The LHA mark centered on the chest. A training tee with a plain back.',
      ar: 'شعار LHA يتوسّط الصدر على تيشيرت تدريب بظهر سادة.',
    },
    category: 'clothing',
    subcategory: 't-shirts',
    productType: 'Performance T-Shirt',
    price: 20,
    colors: [
      { ...C.black, image: '/images/products/lha-logo-performance-tee-black.webp' },
      { ...C.grey, image: '/images/products/lha-logo-performance-tee-grey.webp' },
    ],
    stockPerVariant: 12,
    material: { en: 'Quick-dry performance polyester', ar: 'بوليستر أداء سريع الجفاف' },
    fit: { en: 'Athletic fit', ar: 'قصة رياضية' },
    care: { en: 'Machine wash cold, hang dry.', ar: 'يُغسل بارداً ويُجفف بالتعليق.' },
    features: {
      en: ['Centered LHA logo', 'Dri-Fit hem detail', 'Clean back'],
      ar: ['شعار LHA في المنتصف', 'تفصيل Dri-Fit عند الحافة', 'ظهر سادة'],
    },
    sizeGuide: 't-shirts',
    newArrival: true,
    image: '/images/products/lha-logo-performance-tee-black.webp',
    related: ['p016', 'p017', 'p018'],
  }),
  product({
    id: 'p020',
    slug: 'libya-hoops-academy-tee',
    sku: 'LHA-TEE-ACADEMY',
    name: { en: 'LHA Academy Tee', ar: 'LHA Academy Tee' },
    description: {
      en: 'The academy name in bold type on a short-sleeve tee.',
      ar: 'اسم الأكاديمية بحروف عريضة على تيشيرت قصير الأكمام.',
    },
    category: 'clothing',
    subcategory: 't-shirts',
    productType: 'T-Shirt',
    price: 20,
    colors: [
      { ...C.black, image: '/images/products/libya-hoops-academy-tee-black.webp' },
      { ...C.grey, image: '/images/products/libya-hoops-academy-tee-grey.webp' },
    ],
    stockPerVariant: 12,
    material: { en: 'Performance cotton blend', ar: 'مزيج قطني للأداء' },
    fit: { en: 'Regular athletic fit', ar: 'قصة رياضية عادية' },
    care: { en: 'Machine wash cold.', ar: 'يُغسل بارداً.' },
    features: {
      en: ['Bold academy typography', 'Short sleeves', 'Clean back'],
      ar: ['طباعة الأكاديمية', 'أكمام قصيرة', 'ظهر سادة'],
    },
    sizeGuide: 't-shirts',
    newArrival: true,
    image: '/images/products/libya-hoops-academy-tee-black.webp',
    related: ['p014', 'p019', 'p021'],
  }),
  product({
    id: 'p021',
    slug: 'lha-chest-logo-tank',
    sku: 'LHA-TANK-CHEST',
    name: { en: 'LHA Pro Tank', ar: 'LHA Pro Tank' },
    description: {
      en: 'A close-fitting training tank with a small LHA mark on the chest.',
      ar: 'قميص تدريب بلا أكمام، بقصّة ملاصقة للجسم وشعار LHA صغير على الصدر.',
    },
    category: 'clothing',
    subcategory: 'compression',
    productType: 'Performance Tank',
    price: 16,
    colors: [
      { ...C.white, image: '/images/products/lha-chest-logo-tank-white.webp' },
      { ...C.black, image: '/images/products/lha-chest-logo-tank-black.webp' },
    ],
    stockPerVariant: 12,
    material: { en: 'Stretch performance knit', ar: 'نسيج أداء مرن' },
    fit: { en: 'Compression fit', ar: 'قصة ضاغطة' },
    care: { en: 'Machine wash cold.', ar: 'يُغسل بارداً.' },
    features: {
      en: ['Sleeveless', 'Compact chest logo', 'Four-way stretch'],
      ar: ['بدون أكمام', 'شعار صغير على الصدر', 'مرونة رباعية'],
    },
    sizeGuide: 'compression',
    newArrival: true,
    image: '/images/products/lha-chest-logo-tank-white.webp',
    related: ['p022', 'p023', 'p019'],
  }),
  product({
    id: 'p022',
    slug: 'lha-center-logo-tank',
    sku: 'LHA-TANK-CENTER',
    name: { en: 'LHA Pro Logo Tank', ar: 'LHA Pro Logo Tank' },
    description: {
      en: 'A close-fitting training tank with the LHA mark centered on the chest.',
      ar: 'قميص تدريب بلا أكمام، بقصّة ملاصقة للجسم وشعار LHA في منتصف الصدر.',
    },
    category: 'clothing',
    subcategory: 'compression',
    productType: 'Performance Tank',
    price: 16,
    colors: [
      { ...C.white, image: '/images/products/lha-center-logo-tank-white.webp' },
      { ...C.black, image: '/images/products/lha-center-logo-tank-black.webp' },
    ],
    stockPerVariant: 12,
    material: { en: 'Stretch performance knit', ar: 'نسيج أداء مرن' },
    fit: { en: 'Compression fit', ar: 'قصة ضاغطة' },
    care: { en: 'Machine wash cold.', ar: 'يُغسل بارداً.' },
    features: {
      en: ['Sleeveless', 'Centered logo', 'Four-way stretch'],
      ar: ['بدون أكمام', 'شعار وسطي', 'مرونة رباعية'],
    },
    sizeGuide: 'compression',
    newArrival: true,
    image: '/images/products/lha-center-logo-tank-white.webp',
    related: ['p021', 'p023', 'p019'],
  }),
  product({
    id: 'p023',
    slug: 'lha-compression-long-sleeve',
    sku: 'LHA-COMP-LS',
    name: { en: 'LHA Pro Long Sleeve', ar: 'LHA Pro Long Sleeve' },
    description: {
      en: 'A long-sleeve compression layer with the LHA mark at the center of the chest.',
      ar: 'قميص ضاغط بأكمام طويلة وشعار LHA في منتصف الصدر.',
    },
    category: 'clothing',
    subcategory: 'compression',
    productType: 'Compression Top',
    price: 17,
    colors: [
      { ...C.white, image: '/images/products/lha-compression-long-sleeve-white.webp' },
      { ...C.black, image: '/images/products/lha-compression-long-sleeve-black.webp' },
    ],
    stockPerVariant: 12,
    material: { en: 'Four-way stretch compression fabric', ar: 'قماش ضاغط بمرونة رباعية' },
    fit: { en: 'Compression fit', ar: 'قصة ضاغطة' },
    care: { en: 'Machine wash cold, hang dry.', ar: 'يُغسل بارداً ويُجفف بالتعليق.' },
    features: {
      en: ['Long sleeves', 'Centered logo', 'Moisture-wicking'],
      ar: ['أكمام طويلة', 'شعار وسطي', 'طارد للرطوبة'],
    },
    sizeGuide: 'compression',
    newArrival: true,
    image: '/images/products/lha-compression-long-sleeve-white.webp',
    related: ['p021', 'p022', 'p024'],
  }),

  product({
    id: 'p024',
    slug: 'lha-full-length-compression-tights',
    sku: 'LHA-CMP-FULL',
    name: { en: 'LHA Pro Tights', ar: 'LHA Pro Tights' },
    description: {
      en: 'Full-length compression tights with a firm waistband and the LHA mark on the lower leg.',
      ar: 'بنطال ضاغط بطول الساق، بخصر ثابت وشعار LHA فوق الكاحل.',
    },
    category: 'clothing',
    subcategory: 'compression',
    productType: 'Compression Tights',
    price: 17,
    sizes: ['S', 'M', 'L', 'XL'],
    colors: [
      { ...C.black, image: '/images/products/lha-full-length-compression-tights-black.webp' },
      { ...C.white, image: '/images/products/lha-full-length-compression-tights-white.webp' },
    ],
    stockPerVariant: 10,
    material: { en: 'Four-way stretch compression knit', ar: 'نسيج ضاغط بمرونة رباعية' },
    fit: { en: 'Second-skin compression fit', ar: 'قصة ضاغطة محكمة' },
    care: { en: 'Machine wash cold, no fabric softener.', ar: 'يُغسل بارداً، بدون منعّم أقمشة.' },
    features: {
      en: ['Full-length support', 'Performance waistband', 'Flatlock seams'],
      ar: ['دعم كامل الطول', 'خصر رياضي ثابت', 'حياكة مسطحة'],
    },
    sizeGuide: 'compression-bottoms',
    newArrival: true,
    image: '/images/products/lha-full-length-compression-tights-black.webp',
    related: ['p023', 'p025', 'p018'],
  }),
  product({
    id: 'p025',
    slug: 'lha-one-leg-compression-tights',
    sku: 'LHA-CMP-ONELEG',
    name: { en: 'LHA Pro One-Leg Tights', ar: 'LHA Pro One-Leg Tights' },
    description: {
      en: 'One full compression leg and one short leg, cut to layer under court shorts.',
      ar: 'بنطال ضاغط بساق طويلة وأخرى قصيرة، يُلبس تحت شورت الملعب.',
    },
    category: 'clothing',
    subcategory: 'compression',
    productType: 'One-Leg Compression Tights',
    price: 17,
    sizes: ['S', 'M', 'L', 'XL'],
    colors: [
      { ...C.black, image: '/images/products/lha-one-leg-compression-tights-black.webp' },
      { ...C.white, image: '/images/products/lha-one-leg-compression-tights-white.webp' },
    ],
    stockPerVariant: 10,
    material: { en: 'Four-way stretch compression knit', ar: 'نسيج ضاغط بمرونة رباعية' },
    fit: { en: 'Second-skin asymmetric fit', ar: 'قصة ضاغطة غير متماثلة' },
    care: { en: 'Machine wash cold, no fabric softener.', ar: 'يُغسل بارداً، بدون منعّم أقمشة.' },
    features: {
      en: ['Asymmetric one-leg cut', 'Flatlock seams', 'LHA logo details'],
      ar: ['قصة بساق واحدة', 'حياكة مسطحة', 'تفاصيل شعار LHA'],
    },
    sizeGuide: 'compression-bottoms',
    newArrival: true,
    image: '/images/products/lha-one-leg-compression-tights-black.webp',
    related: ['p024', 'p023', 'p018'],
  }),
  product({
    id: 'p026',
    slug: 'lha-sleeve-logo-performance-tee',
    sku: 'LHA-TEE-SLEEVE',
    name: { en: 'LHA Pro Tee', ar: 'LHA Pro Tee' },
    description: {
      en: 'LHA marks on both sleeves leave the front and back of this fitted tee plain.',
      ar: 'تيشيرت بقصّة ملاصقة للجسم. شعار LHA على كل كمّ والصدر والظهر سادة.',
    },
    category: 'clothing',
    subcategory: 'compression',
    productType: 'Performance T-Shirt',
    price: 17,
    colors: [
      { ...C.black, image: '/images/products/lha-sleeve-logo-performance-tee-black.webp' },
      { ...C.white, image: '/images/products/lha-sleeve-logo-performance-tee-white.webp' },
    ],
    stockPerVariant: 12,
    material: {
      en: 'Moisture-wicking stretch performance knit',
      ar: 'نسيج أداء مرن وطارد للرطوبة',
    },
    fit: { en: 'Fitted athletic cut', ar: 'قصة رياضية ضيقة' },
    care: { en: 'Machine wash cold, hang dry.', ar: 'يُغسل بارداً ويُجفف بالتعليق.' },
    features: {
      en: ['LHA logos on both sleeves', 'Clean front and back', 'Four-way stretch'],
      ar: ['شعار LHA على كلا الكمين', 'واجهة وظهر سادة', 'مرونة رباعية الاتجاهات'],
    },
    sizeGuide: 'compression',
    newArrival: true,
    image: '/images/products/lha-sleeve-logo-performance-tee-black.webp',
    related: ['p019', 'p020', 'p023'],
  }),

  product({
    id: 'p027',
    slug: 'lha-elite-basketball-backpack',
    sku: 'LHA-BAG-ELITE',
    name: { en: 'LHA Elite Pack', ar: 'LHA Elite Pack' },
    description: {
      en: 'A basketball backpack with a structured base, zipped compartments and a side pocket for your bottle. ELITE lettering on the front.',
      ar: 'حقيبة كرة سلّة بقاعدة ثابتة وجيوب بسحّاب وجيب جانبي للقارورة. على الواجهة كلمة ELITE.',
    },
    category: 'accessories',
    subcategory: 'bags',
    productType: 'Basketball Backpack',
    available: false,
    comingSoon: true,
    price: 0,
    sizes: ['One Size'],
    colors: [
      { ...C.black, image: '/images/products/lha-elite-basketball-backpack-black.webp' },
      { ...C.white, image: '/images/products/lha-elite-basketball-backpack-white.webp' },
      { ...C.camo, image: '/images/products/lha-elite-basketball-backpack-camo.webp' },
    ],
    stockPerVariant: 10,
    material: {
      en: 'Durable performance polyester with reinforced base',
      ar: 'بوليستر متين للأداء مع قاعدة معززة',
    },
    fit: { en: 'Adjustable padded shoulder straps', ar: 'أحزمة كتف مبطنة قابلة للتعديل' },
    care: { en: 'Spot clean with a damp cloth.', ar: 'يُنظف موضعياً بقطعة قماش مبللة.' },
    features: {
      en: ['Structured lower compartment', 'Multiple zip pockets', 'Side mesh bottle pocket'],
      ar: ['قسم سفلي ثابت', 'جيوب متعددة بسحّاب', 'جيب شبكي جانبي للزجاجة'],
    },
    newArrival: true,
    image: '/images/products/lha-elite-basketball-backpack-black.webp',
    related: ['p028'],
  }),
  product({
    id: 'p028',
    slug: 'lha-academy-everyday-backpack',
    sku: 'LHA-BAG-ACADEMY',
    name: { en: 'LHA Academy Pack', ar: 'LHA Academy Pack' },
    description: {
      en: 'An everyday backpack with a roomy main compartment, a front pocket and mesh pockets on both sides.',
      ar: 'حقيبة ظهر يومية بقسم رئيسي واسع وجيب أمامي وجيب شبكي على كل جانب.',
    },
    category: 'accessories',
    subcategory: 'bags',
    productType: 'Everyday Backpack',
    available: false,
    comingSoon: true,
    price: 0,
    sizes: ['One Size'],
    colors: [
      { ...C.black, image: '/images/products/lha-academy-backpack-black.webp' },
      { ...C.red, image: '/images/products/lha-academy-backpack-red.webp' },
      { ...C.beige, image: '/images/products/lha-academy-backpack-beige.webp' },
    ],
    stockPerVariant: 12,
    material: {
      en: 'Durable woven polyester with reinforced lower panel',
      ar: 'بوليستر منسوج متين مع جزء سفلي معزز',
    },
    fit: { en: 'Adjustable padded shoulder straps', ar: 'أحزمة كتف مبطنة قابلة للتعديل' },
    care: { en: 'Spot clean with a damp cloth.', ar: 'يُنظف موضعياً بقطعة قماش مبللة.' },
    features: {
      en: ['Spacious main compartment', 'Front zip pocket', 'Dual side mesh pockets'],
      ar: ['قسم رئيسي واسع', 'جيب أمامي بسحّاب', 'جيبان شبكيان جانبيان'],
    },
    newArrival: true,
    image: '/images/products/lha-academy-backpack-black.webp',
    related: ['p027'],
  }),

  product({
    id: 'p030',
    slug: 'lha-compression-shorts',
    sku: 'LHA-CMP-SHORTS',
    name: { en: 'LHA Pro Shorts', ar: 'LHA Pro Shorts' },
    description: {
      en: 'Compression shorts with flat seams, a firm waistband and the LHA mark.',
      ar: 'شورت ضاغط بخياطة مسطّحة وخصر ثابت وشعار LHA.',
    },
    category: 'clothing',
    subcategory: 'compression',
    productType: 'Compression Shorts',
    price: 16,
    sizes: ['S', 'M', 'L', 'XL'],
    colors: [
      { ...C.black, image: '/images/products/compression-shorts-black.webp' },
      { ...C.white, image: '/images/products/compression-shorts-white.webp' },
    ],
    stockPerVariant: 12,
    material: { en: 'Four-way stretch compression knit', ar: 'نسيج ضاغط بمرونة رباعية' },
    fit: { en: 'Second-skin compression fit', ar: 'قصة ضاغطة محكمة' },
    care: { en: 'Machine wash cold, no fabric softener.', ar: 'يُغسل بارداً، بدون منعّم أقمشة.' },
    features: {
      en: ['Supportive compression fit', 'Flatlock seams', 'LHA logo detail'],
      ar: ['قصة ضاغطة داعمة', 'حياكة مسطحة', 'تفاصيل شعار LHA'],
    },
    sizeGuide: 'compression-bottoms',
    newArrival: true,
    image: '/images/products/compression-shorts-black.webp',
    related: ['p023', 'p024', 'p025'],
  }),
  product({
    id: 'p031',
    slug: 'lha-performance-basketball-socks',
    sku: 'LHA-SOCK-PERF',
    name: { en: 'LHA Court Socks', ar: 'LHA Court Socks' },
    description: {
      en: 'Cushioned basketball socks with ribbed support, ventilation zones and an embroidered LHA mark.',
      ar: 'جوارب كرة سلّة مبطّنة، بنسيج مضلّع ومناطق تهوية وشعار LHA مطرّز.',
    },
    category: 'accessories',
    subcategory: 'socks',
    productType: 'Basketball Socks',
    price: 5,
    sizes: ['S/M', 'L/XL'],
    colors: [
      { ...C.black, image: '/images/products/lha-court-socks-black.webp' },
      { ...C.white, image: '/images/products/lha-court-socks-white.webp' },
    ],
    stockPerVariant: 18,
    material: { en: 'Breathable performance knit', ar: 'نسيج أداء جيد التهوية' },
    fit: { en: 'Supportive crew fit', ar: 'قصة طويلة داعمة' },
    care: { en: 'Machine wash cold, tumble dry low.', ar: 'يُغسل بارداً ويُجفف بحرارة منخفضة.' },
    features: {
      en: ['Cushioned footbed', 'Ribbed ankle support', 'Black and white colour options'],
      ar: ['تبطين أسفل القدم', 'دعم مضلع للكاحل', 'خيارات بالأسود والأبيض'],
    },
    newArrival: true,
    image: '/images/products/lha-court-socks-black.webp',
    related: ['p018', 'p030', 'p027'],
  }),

  product({
    id: 'p029',
    slug: 'lha-premium-fleece-set',
    sku: 'LHA-FLC-PREMIUM',
    name: { en: 'LHA Own The Game Fleece Set', ar: 'LHA Own The Game Fleece Set' },
    description: {
      en: 'A heavyweight fleece set with an oversized hoodie and relaxed drawcord joggers. Cut for all genders.',
      ar: 'طقم فليس ثقيل للجنسين. هودي واسع وبنطال بقصّة مريحة ورباط عند الخصر.',
    },
    category: 'clothing',
    subcategory: 'fleece-sets',
    productType: 'Unisex Premium Fleece Set',
    available: false,
    comingSoon: true,
    price: 0,
    colors: [
      { ...C.black, image: '/images/products/lha-premium-fleece-set-black.webp' },
      {
        ...C.grey,
        name: { en: 'Light Grey', ar: 'رمادي فاتح' },
        image: '/images/products/lha-premium-fleece-set-grey.webp',
      },
      { ...C.cream, image: '/images/products/lha-premium-fleece-set-cream.webp' },
    ],
    stockPerVariant: 10,
    material: { en: 'Heavyweight brushed fleece', ar: 'فليس ثقيل مبطن وناعم' },
    fit: { en: 'Relaxed oversized unisex fit', ar: 'قصة واسعة ومريحة للجنسين' },
    care: {
      en: 'Machine wash cold with similar colours. Hang dry.',
      ar: 'يُغسل بارداً مع ألوان مشابهة ويُجفف بالتعليق.',
    },
    features: {
      en: [
        'Oversized pullover hoodie',
        'Relaxed joggers with drawcord',
        'Subtle LHA Own the Game branding',
      ],
      ar: [
        'هودي واسع بجيب أمامي',
        'بنطال مريح برباط خصر',
        'شعار LHA وعبارة Own the Game بتصميم هادئ',
      ],
    },
    sizeGuide: 'fleece-sets',
    newArrival: true,
    featured: true,
    image: '/images/products/lha-premium-fleece-set-black.webp',
    hoverImage: '/images/products/lha-premium-fleece-set-black-close.webp',
    gallery: [
      '/images/products/lha-premium-fleece-set-black-close.webp',
      '/images/products/lha-premium-fleece-set-grey.webp',
      '/images/products/lha-premium-fleece-set-cream.webp',
    ],
    related: ['p019', 'p017', 'p018'],
  }),

  product({
    id: 'p032',
    slug: 'own-the-game-essential-tee',
    sku: 'LHA-TEE-OTG',
    name: { en: 'LHA Own The Game Tee', ar: 'LHA Own The Game Tee' },
    description: {
      en: 'A relaxed tee with the small Own The Game mark on the chest.',
      ar: 'تيشيرت بقصّة مريحة وعبارة Own The Game بحجم صغير على الصدر.',
    },
    category: 'clothing',
    subcategory: 't-shirts',
    productType: 'T-Shirt',
    available: false,
    comingSoon: true,
    price: 0,
    colors: [
      { ...C.black, image: '/images/products/own-the-game-essential-tee-black.webp' },
      { ...C.grey, image: '/images/products/own-the-game-essential-tee-grey.webp' },
      { ...C.white, image: '/images/products/own-the-game-essential-tee-white.webp' },
    ],
    stockPerVariant: 12,
    material: { en: 'Premium cotton blend', ar: 'مزيج قطني فاخر' },
    fit: { en: 'Relaxed athletic fit', ar: 'قصة رياضية مريحة' },
    care: { en: 'Machine wash cold.', ar: 'يُغسل بارداً.' },
    features: {
      en: ['Small LHA chest mark', 'Three colours'],
      ar: ['شعار LHA صغير', 'ثلاثة ألوان'],
    },
    sizeGuide: 't-shirts',
    newArrival: true,
    featured: true,
    image: '/images/products/own-the-game-essential-tee-black.webp',
    related: ['p033', 'p014'],
  }),
  product({
    id: 'p033',
    slug: 'own-the-game-sleeveless-top',
    sku: 'LHA-TOP-OTG',
    name: { en: 'LHA Own The Game Sleeveless Top', ar: 'LHA Own The Game Sleeveless Top' },
    description: {
      en: 'An oversized sleeveless basketball top with a small LHA chest mark.',
      ar: 'قميص كرة سلّة واسع بلا أكمام وشعار LHA صغير على الصدر.',
    },
    category: 'clothing',
    subcategory: 'tops',
    productType: 'Sleeveless Top',
    available: false,
    comingSoon: true,
    price: 0,
    colors: [
      { ...C.black, image: '/images/products/own-the-game-sleeveless-top-black.webp' },
      { ...C.white, image: '/images/products/own-the-game-sleeveless-top-white.webp' },
      { ...C.grey, image: '/images/products/own-the-game-sleeveless-top-grey.webp' },
    ],
    stockPerVariant: 12,
    material: { en: 'Breathable cotton blend', ar: 'مزيج قطني جيد التهوية' },
    fit: { en: 'Oversized sleeveless fit', ar: 'قصة واسعة بدون أكمام' },
    care: { en: 'Machine wash cold.', ar: 'يُغسل بارداً.' },
    features: {
      en: ['Sleeveless basketball cut', 'Three colours'],
      ar: ['قصة كرة سلة بدون أكمام', 'ثلاثة ألوان'],
    },
    sizeGuide: 'tops',
    newArrival: true,
    featured: true,
    image: '/images/products/own-the-game-sleeveless-top-black.webp',
    related: ['p032', 'p020'],
  }),

  product({
    id: 'p034',
    slug: 'own-the-game-zip-hoodie',
    sku: 'LHA-HOOD-ZIP-OTG',
    name: { en: 'LHA Own The Game Zip Hoodie', ar: 'LHA Own The Game Zip Hoodie' },
    description: {
      en: 'A relaxed hoodie with a full-length zip and the Own The Game mark on the chest.',
      ar: 'هودي بقصّة مريحة وسحّاب بطول الواجهة وعبارة Own The Game على الصدر.',
    },
    category: 'clothing',
    subcategory: 'hoodies',
    productType: 'Full-Zip Hoodie',
    available: false,
    comingSoon: true,
    price: 0,
    colors: [
      { ...C.black, image: '/images/products/own-the-game-zip-hoodie-black.webp' },
      {
        ...C.grey,
        name: { en: 'Light Grey', ar: 'رمادي فاتح' },
        image: '/images/products/own-the-game-zip-hoodie-grey.webp',
      },
      { ...C.cream, image: '/images/products/own-the-game-zip-hoodie-cream.webp' },
    ],
    stockPerVariant: 10,
    material: { en: 'Heavyweight brushed fleece', ar: 'فليس ثقيل مبطن وناعم' },
    fit: { en: 'Relaxed oversized unisex fit', ar: 'قصة واسعة ومريحة للجنسين' },
    care: {
      en: 'Machine wash cold with similar colours. Hang dry.',
      ar: 'يُغسل بارداً مع ألوان مشابهة ويُجفف بالتعليق.',
    },
    features: {
      en: ['Full front zip', 'Split kangaroo pockets', 'Subtle LHA chest branding'],
      ar: ['سحّاب أمامي كامل', 'جيبان أماميان', 'شعار LHA هادئ على الصدر'],
    },
    sizeGuide: 'hoodies',
    newArrival: true,
    featured: true,
    image: '/images/products/own-the-game-zip-hoodie-black.webp',
    related: ['p035', 'p029', 'p032'],
  }),
  product({
    id: 'p035',
    slug: 'own-the-game-crewneck',
    sku: 'LHA-CREW-OTG',
    name: { en: 'LHA Own The Game Crewneck', ar: 'LHA Own The Game Crewneck' },
    description: {
      en: 'A relaxed crewneck sweatshirt with the Own The Game mark on the chest.',
      ar: 'سويت شيرت بياقة دائرية وقصّة مريحة وعبارة Own The Game على الصدر.',
    },
    category: 'clothing',
    subcategory: 'tops',
    productType: 'Crewneck Sweatshirt',
    available: false,
    comingSoon: true,
    price: 0,
    colors: [
      { ...C.black, image: '/images/products/own-the-game-crewneck-black.webp' },
      {
        ...C.grey,
        name: { en: 'Light Grey', ar: 'رمادي فاتح' },
        image: '/images/products/own-the-game-crewneck-grey.webp',
      },
      { ...C.cream, image: '/images/products/own-the-game-crewneck-cream.webp' },
    ],
    stockPerVariant: 10,
    material: { en: 'Heavyweight brushed fleece', ar: 'فليس ثقيل مبطن وناعم' },
    fit: { en: 'Relaxed oversized unisex fit', ar: 'قصة واسعة ومريحة للجنسين' },
    care: {
      en: 'Machine wash cold with similar colours. Hang dry.',
      ar: 'يُغسل بارداً مع ألوان مشابهة ويُجفف بالتعليق.',
    },
    features: {
      en: ['Ribbed crew neck', 'Relaxed drop shoulder', 'Minimal LHA chest branding'],
      ar: ['رقبة دائرية مضلعة', 'كتف منخفض وقصة مريحة', 'شعار LHA بسيط على الصدر'],
    },
    sizeGuide: 'tops',
    newArrival: true,
    featured: true,
    image: '/images/products/own-the-game-crewneck-black.webp',
    related: ['p034', 'p029', 'p032'],
  }),

  product({
    id: 'p036',
    slug: 'own-the-game-fleece-shorts',
    sku: 'LHA-SHORT-FLEECE-OTG',
    name: { en: 'LHA Own The Game Fleece Shorts', ar: 'LHA Own The Game Fleece Shorts' },
    description: {
      en: 'Fleece shorts with side pockets, an elastic drawcord waist and the Own The Game mark.',
      ar: 'شورت فليس بجيوب جانبية وخصر مطاطي برباط وعبارة Own The Game.',
    },
    category: 'clothing',
    subcategory: 'shorts',
    productType: 'Fleece Shorts',
    available: false,
    comingSoon: true,
    price: 0,
    colors: [
      { ...C.black, image: '/images/products/own-the-game-fleece-shorts-black.webp' },
      { ...C.cream, image: '/images/products/own-the-game-fleece-shorts-cream.webp' },
    ],
    stockPerVariant: 12,
    material: { en: 'Heavyweight brushed fleece', ar: 'فليس ثقيل مبطن وناعم' },
    fit: { en: 'Relaxed above-knee fit', ar: 'قصة مريحة فوق الركبة' },
    care: {
      en: 'Machine wash cold with similar colours. Hang dry.',
      ar: 'يُغسل بارداً مع ألوان مشابهة ويُجفف بالتعليق.',
    },
    features: {
      en: ['Elastic drawcord waist', 'Side pockets', 'Subtle LHA branding'],
      ar: ['خصر مطاطي برباط', 'جيوب جانبية', 'شعار LHA بسيط'],
    },
    sizeGuide: 'shorts',
    newArrival: true,
    featured: true,
    image: '/images/products/own-the-game-fleece-shorts-black.webp',
    related: ['p034', 'p035', 'p037'],
  }),
  product({
    id: 'p037',
    slug: 'own-the-game-pullover-hoodie',
    sku: 'LHA-HOOD-PULL-OTG',
    name: { en: 'LHA Own The Game Pullover Hoodie', ar: 'LHA Own The Game Pullover Hoodie' },
    description: {
      en: 'An oversized pullover hoodie with a kangaroo pocket and the Own The Game mark on the chest.',
      ar: 'هودي واسع بجيب أمامي متّصل وعبارة Own The Game على الصدر.',
    },
    category: 'clothing',
    subcategory: 'hoodies',
    productType: 'Pullover Hoodie',
    available: false,
    comingSoon: true,
    price: 0,
    colors: [
      { ...C.black, image: '/images/products/own-the-game-pullover-hoodie-black.webp' },
      {
        ...C.grey,
        name: { en: 'Light Grey', ar: 'رمادي فاتح' },
        image: '/images/products/own-the-game-pullover-hoodie-grey.webp',
      },
      { ...C.cream, image: '/images/products/own-the-game-pullover-hoodie-cream.webp' },
    ],
    stockPerVariant: 10,
    material: { en: 'Heavyweight brushed fleece', ar: 'فليس ثقيل مبطن وناعم' },
    fit: { en: 'Relaxed oversized unisex fit', ar: 'قصة واسعة ومريحة للجنسين' },
    care: {
      en: 'Machine wash cold with similar colours. Hang dry.',
      ar: 'يُغسل بارداً مع ألوان مشابهة ويُجفف بالتعليق.',
    },
    features: {
      en: ['Kangaroo pocket', 'Relaxed drop shoulder', 'Minimal chest branding'],
      ar: ['جيب أمامي', 'كتف منخفض وقصة مريحة', 'شعار بسيط على الصدر'],
    },
    sizeGuide: 'hoodies',
    newArrival: true,
    featured: true,
    image: '/images/products/own-the-game-pullover-hoodie-black.webp',
    related: ['p034', 'p035', 'p036'],
  }),
  product({
    id: 'p038',
    slug: 'own-the-game-fleece-pants',
    sku: 'LHA-PANT-FLEECE-OTG',
    name: { en: 'LHA Own The Game Fleece Joggers', ar: 'LHA Own The Game Fleece Joggers' },
    description: {
      en: 'Relaxed fleece pants with an adjustable drawcord, side pockets and the Own The Game mark.',
      ar: 'بنطال فليس بقصّة مريحة ورباط خصر قابل للتعديل وجيوب جانبية وعبارة Own The Game.',
    },
    category: 'clothing',
    subcategory: 'pants',
    productType: 'Fleece Pants',
    available: false,
    comingSoon: true,
    price: 0,
    colors: [{ ...C.black, image: '/images/products/own-the-game-fleece-pants-black.webp' }],
    stockPerVariant: 12,
    material: { en: 'Heavyweight brushed fleece', ar: 'فليس ثقيل مبطن وناعم' },
    fit: { en: 'Relaxed straight-leg fit', ar: 'قصة مستقيمة ومريحة' },
    care: {
      en: 'Machine wash cold with similar colours. Hang dry.',
      ar: 'يُغسل بارداً مع ألوان مشابهة ويُجفف بالتعليق.',
    },
    features: {
      en: ['Adjustable drawcord waist', 'Side pockets', 'Subtle LHA branding'],
      ar: ['خصر برباط قابل للتعديل', 'جيوب جانبية', 'شعار LHA بسيط'],
    },
    sizeGuide: 'pants',
    newArrival: true,
    featured: true,
    image: '/images/products/own-the-game-fleece-pants-black.webp',
    related: ['p034', 'p036', 'p037'],
  }),
];

// ── Selectors ──
export const getProduct = (slug) => products.find((p) => p.slug === slug);
export const getProductById = (id) => products.find((p) => p.id === id);

export function getCartColorName(item) {
  if (!item.color) return item.colorName || '';
  const product = getProduct(item.slug) || getProductById(item.id);
  const color = product?.colors.find((choice) => choice.key === item.color);
  return color?.name || item.colorName || C[item.color]?.name || item.color;
}
export const featuredProducts = () => products.filter((p) => p.featured);
export const newArrivals = () => products.filter((p) => p.newArrival);
export const bestSellers = () => products.filter((p) => p.bestSeller);
export const productsByCategory = (cat) => products.filter((p) => p.category === cat);
export const productsBySubcategory = (cat, sub) =>
  products.filter((p) => p.category === cat && p.subcategory === sub);
export const relatedProducts = (product, limit = 4) =>
  (product?.related || []).map(getProductById).filter(Boolean).slice(0, limit);
export const isLowStock = (p) => p.availability === 'in-stock' && p.stock <= p.lowStockThreshold;

// All colours/sizes present in the catalogue (drives shop filters).
export const allColors = Array.from(
  new Map(products.flatMap((p) => p.colors).map((c) => [c.key, c])).values(),
);
export const allSizes = Array.from(new Set(products.flatMap((p) => p.sizes)));

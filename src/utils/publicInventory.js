export function publicInventory(data) {
  if (!Array.isArray(data?.variants)) return null;
  if (data.authority === 'not-enabled' && data.variants.length === 0) {
    return { authority: 'not-enabled', variants: [] };
  }
  if (data.authority !== 'center-vision' || data.variants.length === 0) return null;

  const seen = new Set();
  const variants = [];
  for (const row of data.variants) {
    if (
      typeof row?.sku !== 'string' ||
      !row.sku ||
      row.sku !== row.sku.trim() ||
      seen.has(row.sku) ||
      !Number.isSafeInteger(row.available) ||
      row.available < 0
    )
      return null;
    seen.add(row.sku);
    // Older releases do not include prices. Never coerce invalid prices to zero.
    const { sku, available, price } = row;
    if (
      price !== undefined &&
      (typeof price !== 'number' ||
        price <= 0 ||
        !Number.isSafeInteger(Math.round(price * 10000)) ||
        Number(price.toFixed(4)) !== price)
    )
      return null;
    variants.push(price === undefined ? { sku, available } : { sku, available, price });
  }
  const pages = publicEditions(data.editions, variants);
  return { authority: 'center-vision', variants, ...(pages.length ? { editions: pages } : {}) };
}

// Allow only a public bilingual edition with validated inventory identities. Do not
// forward internal product metadata, owner ids, arbitrary image URLs, or draft copy.
const editionSizes = ['XS', 'S', 'M', 'L', 'XL', 'XXL', 'S/M', 'L/XL', 'OS'];
const editionColors = ['black', 'white', 'grey', 'red', 'beige', 'cream', 'camo'];
const validText = (value, limit) =>
  typeof value === 'string' && value.trim() && value.length <= limit && !/[<>\0]/.test(value);
const gearImage = (value) =>
  typeof value === 'string' &&
  value.length <= 180 &&
  (/^\/images\/products\/[a-z0-9_-]+\.(?:webp|png|jpg)$/i.test(value) ||
    /^\/api\/center-vision-inventory\?image=g-[0-9a-f]{64}$/.test(value));
function publicEditions(raw, variants) {
  if (!Array.isArray(raw) || raw.length > 100) return [];
  const seen = new Set(),
    used = new Set();
  const priced = new Set(variants.filter((x) => x.price > 0).map((x) => x.sku));
  const pages = [];
  for (const row of raw) {
    const { slug, fields, variants: options } = row ?? {};
    if (
      typeof slug !== 'string' ||
      slug.length > 70 ||
      !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) ||
      seen.has(slug)
    )
      return [];
    const { nameAr, nameEn, descriptionAr, descriptionEn, category, subcategory, image } =
      fields ?? {};
    if (
      !validText(nameAr, 140) ||
      !validText(nameEn, 140) ||
      !validText(descriptionAr, 900) ||
      !validText(descriptionEn, 900) ||
      !['clothing', 'accessories'].includes(category) ||
      !validText(subcategory, 70) ||
      !gearImage(image) ||
      !Array.isArray(options) ||
      options.length > 60 ||
      slug.startsWith('lha-cv-') !== Boolean(options.length)
    )
      return [];
    const keys = new Set(),
      ids = [];
    for (const option of options) {
      const { sku, size, color } = option ?? {};
      if (
        typeof sku !== 'string' ||
        !/^LHA-CV-[A-Z0-9]+(?:-[A-Z0-9]+)*$/.test(sku) ||
        !priced.has(sku) ||
        used.has(sku) ||
        !editionSizes.includes(size) ||
        !editionColors.includes(color) ||
        keys.has(size + ':' + color)
      )
        return [];
      used.add(sku);
      keys.add(size + ':' + color);
      ids.push({ sku, size, color });
    }
    const gallery = [];
    if (fields.gallery !== undefined) {
      if (!Array.isArray(fields.gallery) || fields.gallery.length > 12) return [];
      for (const photo of fields.gallery) {
        if (
          !gearImage(photo?.image) ||
          (photo.color !== 'all' &&
            (!editionColors.includes(photo.color) ||
              (ids.length && !ids.some((v) => v.color === photo.color)))) ||
          gallery.some((v) => v.color === photo.color && v.image === photo.image)
        )
          return [];
        gallery.push({ image: photo.image, color: photo.color });
      }
    }
    seen.add(slug);
    pages.push({
      slug,
      fields: {
        nameAr,
        nameEn,
        descriptionAr,
        descriptionEn,
        category,
        subcategory,
        image,
        ...(gallery.length ? { gallery } : {}),
      },
      variants: ids,
    });
  }
  return pages;
}

// Retain the existing SKU -> quantity object. Metadata belongs only to its
// corresponding immutable inventory response, never to a subsequent snapshot.
const editions = new WeakMap();
export function rememberEditions(snapshot, data) {
  if (data.editions?.length) editions.set(snapshot, data);
}
export const editionFeed = (stock) => editions.get(stock);

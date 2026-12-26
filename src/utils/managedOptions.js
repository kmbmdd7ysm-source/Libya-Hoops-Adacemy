// Only the reviewed public projection may cross the storefront boundary.
export const additionalPeriods = Array.from('abcdef', (c) => 'option-' + c);
const trainingCover = (image) =>
  typeof image === 'string' && /^\/api\/center-vision-inventory\?image=t-[a-f0-9]{64}$/.test(image);
const publicText = (value, max, language) =>
  typeof value === 'string' && value.length <= max && !/[<>\0]/.test(value) && language.test(value);

// A listing edits the public copy and cover of an existing plan. Its editorial
// revision is independent of the purchased course edition and its access terms.
export function publicTrainingListing(publicId, fields) {
  if (!/^LHA-ONLINE-OT(?:0[1-5]|1[0-4])$/.test(publicId) || !fields) return null;
  const { nameAr, nameEn, descriptionAr, descriptionEn, coverImage, revision } = fields;
  if (
    !Number.isSafeInteger(revision) ||
    revision < 1 ||
    !trainingCover(coverImage) ||
    !publicText(nameAr, 160, /\p{Script=Arabic}/u) ||
    !publicText(nameEn, 160, /[a-z]/i) ||
    !publicText(descriptionAr, 900, /\p{Script=Arabic}/u) ||
    !publicText(descriptionEn, 900, /[a-z]/i)
  )
    return null;
  return { nameAr, nameEn, descriptionAr, descriptionEn, coverImage, revision };
}

export function managedFields(publication, tiers) {
  const { eligibilityAr, eligibility, coverImage, durationDays, options = [] } = publication;
  if (
    eligibilityAr !== undefined &&
    (typeof eligibilityAr !== 'string' ||
      !/\p{Script=Arabic}/u.test(eligibilityAr) ||
      /[<>\0]/.test(eligibilityAr) ||
      eligibilityAr.length > 240 ||
      !/[a-z]/i.test(eligibility))
  )
    return null;
  if (coverImage !== undefined && !trainingCover(coverImage)) return null;
  if (
    !Array.isArray(options) ||
    options.length > additionalPeriods.length ||
    Object.keys(tiers).length !== options.length + 1
  )
    return null;
  const days = new Set([durationDays]);
  const keys = new Set();
  const approved = [];
  for (const choice of options) {
    const { period, durationDays: duration, price } = choice ?? {};
    if (
      !additionalPeriods.includes(period) ||
      keys.has(period) ||
      !Number.isInteger(duration) ||
      duration < 1 ||
      duration > 3650 ||
      days.has(duration) ||
      !Number.isFinite(price) ||
      price <= 0 ||
      price > 99999999 ||
      Number(price.toFixed(2)) !== price ||
      tiers[period] !== price
    )
      return null;
    days.add(duration);
    keys.add(period);
    approved.push({ period, durationDays: duration, price });
  }
  return {
    ...(eligibilityAr && { eligibilityAr }),
    ...(coverImage && { coverImage }),
    ...(approved.length && { options: approved }),
  };
}

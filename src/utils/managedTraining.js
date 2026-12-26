import { managedFields } from './managedOptions.js';
import { currentCommerceSetting } from '../services/commerceSettings.js';

// The server reserves this namespace for approved, immutable, bilingual editions.
// Copy only public fields. The PDF, lesson texts and private references stay at Center.
export const managedId = (id) => typeof id === 'string' && /^ot9\d{12}$/.test(id);
const text = (value, limit) =>
  typeof value === 'string' && value.trim() && value.length <= limit && !/[<>\0]/.test(value);

export function managedProgram(id, offers) {
  if (!managedId(id) || !(offers instanceof Map) || !currentCommerceSetting(offers)) return null;
  const key = 'LHA-ONLINE-' + id.toUpperCase();
  const offer = offers.get(key);
  const { nameAr, nameEn, eligibility, durationDays, revision } = offer?.publication ?? {};
  if (
    offer?.publicId !== key ||
    offer.currency !== 'USD' ||
    !Number.isFinite(offer.price) ||
    offer.price <= 0 ||
    offer.tiers?.standard !== offer.price ||
    !text(nameAr, 160) ||
    !/\p{Script=Arabic}/u.test(nameAr) ||
    !text(nameEn, 160) ||
    !/[a-z]/i.test(nameEn) ||
    !text(eligibility, 240) ||
    !Number.isInteger(durationDays) ||
    durationDays < 1 ||
    durationDays > 3650 ||
    !Number.isSafeInteger(revision) ||
    revision < 1
  )
    return null;
  const fields = managedFields(offer.publication, offer.tiers);
  if (!fields) return null;
  const choices = fields.options
    ? [{ period: 'standard', durationDays, price: offer.price }, ...fields.options]
    : null;
  return {
    id,
    slug: id,
    revision,
    available: true,
    price: offer.price,
    title: { en: nameEn, ar: nameAr },
    description: { en: eligibility, ar: fields.eligibilityAr ?? eligibility },
    coverImage: fields.coverImage ?? '/images/training/full-body-strength.webp',
    duration: planLength(durationDays),
    ...(choices && {
      purchaseOptions: choices.map(({ period, durationDays: days, price }) => {
        const label = planLength(days);
        return { id: period, price, label, duration: label };
      }),
    }),
  };
}

export function managedPrograms(offers) {
  if (!(offers instanceof Map)) return [];
  const result = [];
  for (const key of offers.keys()) {
    if (typeof key !== 'string' || !key.startsWith('LHA-ONLINE-OT9')) continue;
    const program = managedProgram(key.slice('LHA-ONLINE-'.length).toLowerCase(), offers);
    if (program) result.push(program);
  }
  return result;
}

function planLength(durationDays) {
  const weeks = durationDays / 7;
  return Number.isInteger(weeks)
    ? {
        en: weeks + (weeks === 1 ? ' week' : ' weeks'),
        ar:
          weeks === 1
            ? 'أسبوع'
            : weeks === 2
              ? 'أسبوعان'
              : weeks + (weeks <= 10 ? ' أسابيع' : ' أسبوعًا'),
      }
    : {
        en: durationDays + (durationDays === 1 ? ' day' : ' days'),
        ar:
          durationDays === 1
            ? 'يوم'
            : durationDays === 2
              ? 'يومان'
              : durationDays + (durationDays <= 10 ? ' أيام' : ' يومًا'),
      };
}

import { normalizeEventLines } from './eventRegistration';
import { canonicalVariantSku } from './variantSku';
import { currentCommerceSetting } from '../services/commerceSettings';
import { managedProgram, managedId } from './managedTraining.js';
import { validTrainingPeriods } from './trainingLine';

const text = (value) => typeof value === 'string' && value.trim().length > 0;
const optionalText = (value) => value == null || typeof value === 'string';
export const cartSku = (line) =>
  canonicalVariantSku(typeof line.sku === 'string' ? line.sku.toUpperCase() : '');
export const positiveQuantity = (value) => Number.isSafeInteger(value) && value > 0;
export function quantityLimit(line) {
  if (line.type === 'training' || line.type === 'event') return 1;
  if (line.maxStock == null) return 99;
  return validAmount(line.maxStock, true) ? Math.min(Number(line.maxStock), 99) : 0;
}

// A recoverable identity is not a quote. Keep missing prices out of Money,
// which accepts null as zero when coerced directly.
export function quotedPrice(value) {
  if (
    !['string', 'number'].includes(typeof value) ||
    !/^\d{1,16}(?:\.\d{1,4})?$/.test(String(value)) ||
    !(Number(value) > 0) ||
    !Number.isSafeInteger(Math.round(Number(value) * 100))
  )
    return null;
  return Number(value);
}
export function trainingPrice(line, offers) {
  if (!(offers instanceof Map) || !currentCommerceSetting(offers)) return null;
  if (
    managedId(line.id) &&
    (!line.publicationRevision ||
      managedProgram(line.id, offers)?.revision !== line.publicationRevision)
  )
    return null;
  const offer = offers.get('LHA-ONLINE-' + line.id.toUpperCase());
  const period = line.purchaseOption ?? 'standard';
  if (
    offer?.currency !== 'USD' ||
    typeof period !== 'string' ||
    !Object.hasOwn(offer.tiers ?? {}, period) ||
    typeof offer.tiers[period] !== 'number' ||
    (offer.price !== undefined &&
      (typeof offer.price !== 'number' ||
        quotedPrice(offer.price) === null ||
        (period === 'standard' && offer.price !== offer.tiers.standard))) ||
    !validTrainingPeriods(offer.availablePeriods, offer.tiers ?? {}) ||
    (offer.availablePeriods && !offer.availablePeriods.includes(period))
  )
    return null;
  return quotedPrice(offer.tiers?.[period]);
}
function validAmount(value, whole = false) {
  if (value == null) return true;
  if (typeof value === 'string' && /^\d+(?:\.\d+)?$/.test(value)) value = Number(value);
  return Number.isFinite(value) && value >= 0 && (!whole || Number.isSafeInteger(value));
}
const label = (value) =>
  optionalText(value) ||
  (typeof value === 'object' &&
    !Array.isArray(value) &&
    optionalText(value.en) &&
    optionalText(value.ar));

export function validCartLine(line) {
  return (
    text(line?.key) &&
    text(line.id) &&
    (line.cartGeneration === undefined ||
      (typeof line.cartGeneration === 'string' &&
        /^[a-zA-Z0-9_:-]{1,128}$/.test(line.cartGeneration))) &&
    Number.isSafeInteger(line.quantity) &&
    line.quantity > 0 &&
    (line.type !== 'product' || line.quantity <= 99) &&
    validAmount(line.price) &&
    Number.isSafeInteger(Math.round(Number(line.price ?? 0) * 100) * line.quantity) &&
    validAmount(line.maxStock, true) &&
    optionalText(line.image) &&
    optionalText(line.href) &&
    optionalText(line.size) &&
    optionalText(line.color) &&
    label(line.name) &&
    label(line.colorName)
  );
}

// Older carts can contain quantities saved as strings. Recover each line
// independently so that one incomplete entry cannot break the entire bag.
export function readCartLines(saved) {
  if (!Array.isArray(saved)) return [];
  const lines = [];
  for (const entry of saved) {
    const line =
      typeof entry?.quantity === 'string' && /^\d+$/.test(entry.quantity)
        ? { ...entry, quantity: Number(entry.quantity) }
        : entry;
    if (validCartLine(line)) lines.push(line);
    else if (line && (cartSku(line) || line.type === 'training')) {
      // An obsolete price can be replaced from the exact central SKU or tier.
      // Do not repair a damaged identity, quantity or label by guessing.
      const restored = { ...line, price: null };
      if (validCartLine(restored)) lines.push(restored);
    }
  }
  return normalizeEventLines(lines);
}

import { normalizeEventLines } from './eventRegistration';

const text = (value) => typeof value === 'string' && value.trim().length > 0;
const optionalText = (value) => value == null || typeof value === 'string';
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
  }
  return normalizeEventLines(lines);
}

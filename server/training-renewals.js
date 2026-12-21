const enrollment = (ref) => typeof ref === 'string' && /^LHA-E-\d{1,20}$/.test(ref);
const validText = (value, max) =>
  typeof value === 'string' && !!value.trim() && value.length <= max;

// Explicit projection protects account material and keeps contact, financial
// and delivery internals out of the browser. A suspended grant can return only
// a cancellation control, with no title or material.
function publicPlan(row) {
  if (!enrollment(row?.enrollmentPublicId) || !row.renewal) return null;
  const { enrollmentPublicId, programPublicId, startDate, endDate, nameAr, nameEn } = row;
  const { method, enabled, revision, sent } = row.renewal;
  if (
    ![null, 'cash', 'bank_transfer'].includes(method) ||
    typeof enabled !== 'boolean' ||
    typeof sent !== 'boolean' ||
    !Number.isSafeInteger(revision) ||
    revision < 0 ||
    ((enabled || sent) && revision === 0) ||
    (enabled && sent)
  )
    return null;
  const renewal = { method, enabled, revision, sent };
  if (programPublicId === undefined)
    return enabled && method === null ? { enrollmentPublicId, renewal } : null;
  if (
    typeof programPublicId !== 'string' ||
    !/^LHA-ONLINE-OT(?:\d{2}|9\d{12})$/.test(programPublicId) ||
    !validText(nameAr, 240) ||
    !validText(nameEn, 240) ||
    !validText(startDate, 40) ||
    !validText(endDate, 40) ||
    !(Date.parse(startDate) <= Date.now() && Date.now() < Date.parse(endDate))
  )
    return null;
  const plan = { enrollmentPublicId, programPublicId, startDate, endDate, nameAr, nameEn, renewal };
  if (/^LHA-ONLINE-OT\d{2}$/.test(programPublicId))
    return row.fileAvailable === true ? { ...plan, fileAvailable: true } : plan;
  const { materialAr, materialEn } = row;
  return validText(materialAr, 8000) && validText(materialEn, 8000)
    ? { ...plan, materialAr, materialEn }
    : null;
}

export function renewalPage(result, after) {
  if (!Array.isArray(result?.plans) || result.plans.length > 50) return null;
  const { next } = result;
  if (next !== null && (!enrollment(next) || (after !== 'first' && next <= after))) return null;
  const plans = result.plans.map(publicPlan);
  const seen = new Set();
  for (const plan of plans) {
    if (!plan || seen.has(plan.enrollmentPublicId)) return null;
    seen.add(plan.enrollmentPublicId);
  }
  return { plans, next };
}

export function renewalReceipt(result, body) {
  if (
    !enrollment(result?.enrollmentPublicId) ||
    result.enrollmentPublicId !== body.enrollmentPublicId ||
    typeof result.enabled !== 'boolean' ||
    result.enabled !== body.enabled ||
    !Number.isSafeInteger(body.revision) ||
    body.revision < 0 ||
    result.revision !== body.revision + 1
  )
    return null;
  const { enrollmentPublicId, revision, enabled } = result;
  return { enrollmentPublicId, revision, enabled };
}

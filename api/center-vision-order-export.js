// Orders now originate in Center Vision. Old release callbacks cannot export customer data.
export default function handler(_req, res) {
  res.setHeader('Cache-Control', 'no-store');
  return res.status(410).json({ ok: false, error: 'legacy_order_export_retired' });
}

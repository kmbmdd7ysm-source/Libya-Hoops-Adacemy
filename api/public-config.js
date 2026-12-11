// Retired compatibility route for older cached storefronts.
export default function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'HEAD') return res.status(204).end();
  if (req.method !== 'GET') return res.status(405).end();
  return res.status(200).json({ configured: false, supabaseUrl: '', supabaseAnonKey: '' });
}

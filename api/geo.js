export default function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  if (req.method === 'HEAD') return res.status(200).end();
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET, HEAD');
    return res.status(405).end();
  }
  const country = req.headers['x-vercel-ip-country'];
  return res.status(200).json({
    country:
      typeof country === 'string' && /^[a-z]{2}$/i.test(country) ? country.toUpperCase() : '',
  });
}

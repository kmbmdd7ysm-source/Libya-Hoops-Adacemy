const first = (...values) => values.map((value) => String(value || '').trim()).find(Boolean) || '';

// Fail closed if a privileged key is accidentally assigned to a public env variable.
export function isPublicSupabaseKey(key) {
  if (/^sb_publishable_[A-Za-z0-9_-]{10,}$/.test(key)) return true;
  if (key.length > 8192 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(key)) return false;
  try {
    const claims = JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString('utf8'));
    return claims?.role === 'anon';
  } catch {
    return false;
  }
}

function isPublicSupabaseUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && /\.supabase\.(co|in)$/.test(url.hostname) &&
      !url.username && !url.password && !url.search && !url.hash && url.pathname === '/';
  } catch {
    return false;
  }
}

export default function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    return res.status(405).json({ error: 'method_not_allowed' });
  }

  const supabaseUrl = first(
    process.env.VITE_SUPABASE_URL,
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_URL,
  );
  const supabaseAnonKey = first(
    process.env.VITE_SUPABASE_ANON_KEY,
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY,
    process.env.VITE_SUPABASE_PUBLISHABLE_DEFAULT_KEY,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY,
    process.env.PUBLIC_SUPABASE_ANON_KEY,
    process.env.PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    process.env.SUPABASE_ANON_KEY,
    process.env.SUPABASE_PUBLISHABLE_KEY,
    process.env.SUPABASE_PUBLISHABLE_DEFAULT_KEY,
  );

  res.setHeader('Cache-Control', 'no-store, max-age=0, must-revalidate');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  const configured = isPublicSupabaseUrl(supabaseUrl) && isPublicSupabaseKey(supabaseAnonKey);
  if (req.method === 'HEAD') return res.status(204).end();
  return res.status(200).json({
    configured,
    supabaseUrl: configured ? supabaseUrl : '',
    supabaseAnonKey: configured ? supabaseAnonKey : '',
  });
}

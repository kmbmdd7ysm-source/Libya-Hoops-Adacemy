export const SESSION = '__Host-lha-session';
export const BINDING = '__Host-lha-enrollment';
export const ACTION = '__Host-lha-action';

export function readCookie(req, name) {
  const value =
    (req.headers?.cookie || '')
      .split(';')
      .map((part) => part.trim())
      .find((part) => part.startsWith(name + '='))
      ?.slice(name.length + 1) || '';
  return (name === SESSION ? /^lha_[A-Za-z0-9_-]{43}$/ : /^[A-Za-z0-9_-]{43}$/).test(value)
    ? value
    : '';
}

export function customerCookie(name, value, seconds = 0) {
  return (
    name +
    '=' +
    value +
    '; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=' +
    Math.max(0, Math.floor(seconds))
  );
}

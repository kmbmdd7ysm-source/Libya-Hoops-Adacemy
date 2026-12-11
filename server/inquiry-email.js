export function inquiryEmail(value) {
  if (typeof value !== 'string' || value.includes('\0')) return null;
  const email = value.trim().toLowerCase();
  return email.length <= 240 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}

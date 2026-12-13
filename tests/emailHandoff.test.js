// @vitest-environment node
import { it, vi, expect } from 'vitest';
import { share } from '../src/utils/sharing';
it('encodes the email draft without sending mail or splitting its subject', async () => {
  const location = { href: '' };
  vi.stubGlobal('window', { location });
  try {
    const url = 'https://example.invalid/shop?size=M&color=white';
    await share({ title: 'Academy & Gear', text: 'White', url, method: 'email' });
    const target = new URL(location.href);
    expect(target.protocol).toBe('mailto:');
    expect(target.searchParams.get('subject')).toBe('Academy & Gear');
    expect(target.searchParams.get('body')).toBe('White\n' + url);
  } finally {
    vi.unstubAllGlobals();
  }
});

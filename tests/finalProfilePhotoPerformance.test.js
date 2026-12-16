import { describe, expect, it, vi } from 'vitest';
import { upsertProfile } from '../src/services/sync/cloudState';
import { readFileSync } from 'node:fs';

const read = (file) => readFileSync(file, 'utf8');

describe('final profile photo and quality corrections', () => {
  it('shows an immediate photo preview and saves the chosen avatar', () => {
    const account = read('src/pages/AccountPage.jsx');
    expect(account).toContain('src={photoPreview || profile.avatarUrl}');
    expect(account).toContain('accept="image/*"');
    expect(account).toContain('URL.createObjectURL(file)');
    expect(account).toContain('data.saveProfile({ avatarUrl })');
    expect(account).toContain('auth.applyProfileReceipt(receipt)');
    expect(account).not.toContain('auth.updateMetadata(');
  });

  it.each([
    ['sets a chosen avatar', { avatarUrl: '/avatar.webp' }, { avatar_url: '/avatar.webp' }],
    ['clears a removed avatar', { avatarUrl: '' }, { avatar_url: null }],
    [
      'preserves the existing avatar on unrelated edits',
      { firstName: 'Test' },
      { first_name: 'Test' },
    ],
  ])('%s in the central profile request', async (_label, profile, expected) => {
    const request = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json({}));
    try {
      await upsertProfile('customer-42', profile);
      expect(request).toHaveBeenCalledTimes(1);
      const [url, options] = request.mock.calls[0];
      expect(url).toBe('/api/customer?action=profile');
      expect(options).toMatchObject({
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'X-LHA-Customer-Id': 'customer-42' },
      });
      expect(JSON.parse(options.body)).toEqual(expected);
    } finally {
      request.mockRestore();
    }
  });

  it('removes the avatar from both profile storage and auth metadata', () => {
    const account = read('src/pages/AccountPage.jsx');
    expect(account).toContain("data.saveProfile({ avatarUrl: '' })");
    expect(account).toContain('receipt.avatar_url !== null');
    expect(account).not.toContain('data.saveProfile(nextProfile)');
  });

  it('does not load the large hero video from a synthetic initial scroll event', () => {
    const hero = read('src/components/experience/CinematicHero.jsx');
    expect(hero).not.toContain("addEventListener('scroll', enable");
    expect(hero).toContain('preload="none"');
  });

  it('provides descriptive hero link text and a valid root llms file', () => {
    const hero = read('src/components/experience/CinematicHero.jsx');
    const llms = read('public/llms.txt');
    expect(hero).toContain('Explore training and store paths');
    expect(hero).toContain('استكشف خيارات التدريب والمتجر');
    expect(hero).toContain('href="#home-paths"');
    expect(llms.startsWith('# Libya Hoops Academy')).toBe(true);
    expect(llms).toContain('> Libya Hoops Academy');
    expect(llms).toContain('## Main pages');
  });
});

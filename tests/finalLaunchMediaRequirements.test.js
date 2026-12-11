import { sendFormspree } from '../src/services/formspree';
import { describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

describe('final launch media requirements', () => {
  it('removes the desktop-only WebGL/decorative hero overlay', () => {
    const hero = read('src/components/experience/CinematicHero.jsx');
    expect(hero).not.toContain('HeroDepth');
    expect(hero).not.toContain('hero-vignette');
    expect(hero).not.toContain('hero-noise');
  });

  it('uses the same reliable image component for programs, events and online training', () => {
    for (const file of [
      'src/components/programs/ProgramCard.jsx',
      'src/components/events/EventCard.jsx',
      'src/components/training/TrainingCard.jsx',
    ]) {
      expect(read(file)).toContain('SmartImage');
    }
    const image = read('src/components/common/SmartImage.jsx');
    expect(image).toContain('MEDIA_VERSION');
    expect(image).toContain('decoding="async"');
  });

  it('keeps every referenced program, event and training image in public', () => {
    for (const file of [
      'src/data/programs.js',
      'src/data/events.js',
      'src/data/onlineTraining.js',
    ]) {
      const source = read(file);
      const references = [
        ...source.matchAll(
          /["'](\/images\/(?:programs|events|training)\/[^"']+\.(?:jpg|jpeg|png|webp))["']/gi,
        ),
      ].map((m) => m[1]);
      expect(references.length).toBeGreaterThan(0);
      for (const reference of references) {
        expect(fs.existsSync(path.join(root, 'public', reference))).toBe(true);
      }
    }
  });

  it('does not bypass Center Vision when contact delivery is unavailable', async () => {
    const transport = vi.fn(async () => new Response('', { status: 503 }));
    vi.stubGlobal('fetch', transport);
    try {
      await expect(
        sendFormspree({ formType: 'contact', email: 'fixture@lha.example' }),
      ).rejects.toThrow();
      expect(transport).toHaveBeenCalledTimes(1);
      expect(transport.mock.calls[0][0]).toBe('/api/formspree');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

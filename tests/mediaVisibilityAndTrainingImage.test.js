import { describe, expect, it } from 'vitest';
import { getTraining } from '../src/data/onlineTraining';
import { readFileSync, existsSync } from 'node:fs';

const read = (path) => readFileSync(path, 'utf8');

describe('catalogue media regression', () => {
  it('uses the correct lower-body image for LHA Leg Drive', () => {
    const photo = getTraining('full-week-legs').coverImage;
    expect(photo).toBe('/images/training/full-week-legs.webp');
    expect(existsSync('public' + photo)).toBe(true);
  });

  it.each([
    'src/components/programs/ProgramCard.jsx',
    'src/components/events/EventCard.jsx',
    'src/components/training/TrainingCard.jsx',
  ])('loads card media eagerly on desktop and mobile: %s', (file) => {
    expect(read(file)).toContain('eager');
  });
});

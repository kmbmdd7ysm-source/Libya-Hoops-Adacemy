import { describe, it, expect } from 'vitest';
import { programs, enabledPrograms } from '../src/data/programs';
import { searchFacets, searchSite } from '../src/utils/search';

const results = (...ages) => searchSite('', 999, { types: ['programs'], ages }).programs;
describe('age discovery does not infer enrollment eligibility', () => {
  it('checks every enabled program against each of the nine supported filters and Arabic numerals', () => {
    const groups = enabledPrograms();
    expect(groups).toHaveLength(12);
    const truth = [
      [0],
      [0],
      [0, 1, 2, 6, 7, 8, 9],
      [0, 1, 6, 7, 8, 9],
      [1],
      [1, 2, 6, 7, 8, 9],
      [1, 2, 6, 7, 8, 9],
      [1, 2, 6, 7, 8, 9],
      [3, 4, 10, 11],
    ];
    expect(searchFacets.ages).toHaveLength(truth.length);
    for (const [i, age] of searchFacets.ages.entries()) {
      const expected = truth[i].map((index) => groups[index]);
      expect(results(age)).toEqual(expected);
      expect(results(age.replace(/[0-9]/g, (x) => '٠١٢٣٤٥٦٧٨٩'[x]))).toEqual(expected);
    }
  });
  it('ignores unavailable, incomplete or malformed groups while accepting one valid localized range', () => {
    const added = [
      { enabled: true },
      { enabled: true, ages: { en: 14 } },
      { enabled: true, ages: { en: 'bad-age' } },
      { enabled: true, ages: { ar: 'الأعمار ١٩–٢٢' } },
      { enabled: false, ages: { en: 'Ages 19–22' } },
    ];
    programs.push(...added);
    try {
      expect(results('19-22')).toEqual([added[3]]);
      expect(results('19-19')).toContain(added[3]);
      expect(results('22+')).toContain(added[3]);
      expect(results('23+')).not.toContain(added[3]);
      expect(results(null, 12, 'bad-age', '20–9', '–10', '')).toEqual([]);
      expect(results('Team-based')).toEqual(results('حسب الفريق'));
    } finally {
      programs.splice(-added.length);
    }
  });
});

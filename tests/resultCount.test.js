import { expect, it } from 'vitest';
import { resultCount } from '../src/utils/resultCount';
it.each([
  [0, 'لا توجد نتائج', '0 results'],
  [1, 'نتيجة واحدة', '1 result'],
  [2, 'نتيجتان', '2 results'],
  [3, '3 نتائج', '3 results'],
  [10, '10 نتائج', '10 results'],
  [11, '11 نتيجة', '11 results'],
  [103, '103 نتائج', '103 results'],
])('labels a count of %i in Arabic and English', (n, ar, en) => {
  expect(resultCount(n, 'ar')).toBe(ar);
  expect(resultCount(n, 'en')).toBe(en);
});

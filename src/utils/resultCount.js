// The total is an independent label, not a number concatenated with a noun.
export function resultCount(total, lang) {
  if (lang !== 'ar') return total + (total === 1 ? ' result' : ' results');
  if (total === 0) return 'لا توجد نتائج';
  if (total === 1) return 'نتيجة واحدة';
  if (total === 2) return 'نتيجتان';
  return total + (total % 100 >= 3 && total % 100 <= 10 ? ' نتائج' : ' نتيجة');
}

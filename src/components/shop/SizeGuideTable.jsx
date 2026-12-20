import { useLanguage } from '../../context/LanguageContext';

/**
 * @param {{
 *   guide: typeof import('../../data/sizeGuide').sizeGuides[number],
 *   size?: string,
 *   sizes?: string[],
 *   unit: 'cm' | 'in'
 * }} props
 */
export default function SizeGuideTable({ guide, size, sizes, unit }) {
  const { pick, lang } = useLanguage();
  const label = pick(guide.title);
  const rows = sizes
    ? sizes.map((key) => guide.rows.find(([rowSize]) => rowSize === key) || [key])
    : guide.rows;
  const unitLabel = unit === 'in' ? pick({ en: 'in', ar: 'بوصة' }) : pick({ en: 'cm', ar: 'سم' });
  const numbers = new Intl.NumberFormat(lang, { maximumFractionDigits: 1 });
  const format = (value) =>
    String(value)
      .split('–')
      .map((part) => numbers.format(unit === 'in' ? Number(part) / 2.54 : Number(part)))
      .join('–');
  // Keyboard users can pan wide tables when text is enlarged.
  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
    <div className="size-table-wrap" role="region" aria-label={label} tabIndex={0}>
      <table className="size-table" aria-label={label}>
        <thead>
          <tr>
            {guide.columns.map((column, index) => (
              <th key={column.en} scope="col">
                {pick(column)}
                {index > 0 && <small> ({unitLabel})</small>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(([rowSize, ...measurements]) => (
            <tr key={rowSize} aria-current={rowSize === size ? 'true' : undefined}>
              <th scope="row">
                <bdi dir="ltr">{rowSize}</bdi>
              </th>
              {!measurements.length && (
                <td colSpan={guide.columns.length - 1}>
                  {pick({ en: 'Measurements unavailable', ar: 'القياسات غير متوفرة' })}
                </td>
              )}
              {measurements.map((value, i) => (
                <td key={guide.columns[i + 1].en}>
                  <bdi dir="ltr">{format(value)}</bdi>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

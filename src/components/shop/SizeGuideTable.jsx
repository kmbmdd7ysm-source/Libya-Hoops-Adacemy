import { useLanguage } from '../../context/LanguageContext';

export default function SizeGuideTable({ guide, size }) {
  const { pick } = useLanguage();
  const label = pick(guide.title);
  // Keyboard users can pan wide tables when text is enlarged.
  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
    <div className="size-table-wrap" role="region" aria-label={label} tabIndex={0}>
      <table className="size-table" aria-label={label}>
        <thead>
          <tr>
            {guide.columns.map((column) => (
              <th key={column.en} scope="col">
                {pick(column)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {guide.rows.map(([rowSize, ...measurements]) => (
            <tr key={rowSize} aria-current={rowSize === size ? 'true' : undefined}>
              <th scope="row">
                <bdi>{rowSize}</bdi>
              </th>
              {measurements.map((value, i) => (
                <td key={guide.columns[i + 1].en}>
                  <bdi>{value}</bdi>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

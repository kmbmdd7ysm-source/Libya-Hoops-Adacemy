import { Link } from 'react-router-dom';
import { useLanguage } from '../../context/LanguageContext';
import Price from '../common/Price';
import { comparisonPrices, trainingDetailPath } from '../../data/trainingDiscovery';

export default function TrainingCompare({ programs, duration, pair, changeSelection, clearSelection }) {
  const { pick } = useLanguage();
  const selected = pair.filter(Boolean);
  const canCompare = programs.length >= 2;
  return (
    <section id="compare-training" className="training-compare" tabIndex={-1} aria-labelledby="training-compare-title">
      <div className="training-compare-heading">
        <h3 id="training-compare-title">{pick({ en: 'Compare two plans', ar: 'قارن بين برنامجين' })}</h3>
        <p>{pick({
          en: 'See the differences in level, equipment, focus and listed price.',
          ar: 'شوف الفرق في المستوى والمعدات والتركيز والسعر المعروض.',
        })}</p>
      </div>
      {canCompare ? (
        <>
          <div className="training-compare-controls">
            {pair.map((program, index) => (
              <label key={index}>
                {index === 0 ? pick({ en: 'First program', ar: 'البرنامج الأول' }) : pick({ en: 'Second program', ar: 'البرنامج الثاني' })}
                <select value={program?.slug || ''} onChange={(event) => changeSelection(index, event.target.value)}>
                  <option value="">{pick({ en: 'Choose a program', ar: 'اختار برنامج' })}</option>
                  {programs.map((option) => (
                    <option key={option.slug} value={option.slug} disabled={otherSelected(pair, index, option.slug)}>
                      {pick(option.title)}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          <div className="training-compare-status">
            <p role="status">
              {selected.length === 2
                ? pick({ en: 'Comparing two programs', ar: 'توا تقارن بين برنامجين' })
                : pick({ en: 'Choose two different programs to compare.', ar: 'اختار برنامجين مختلفين للمقارنة.' })}
            </p>
            {selected.length > 0 && (
              <button type="button" className="link-btn" onClick={(event) => {
                event.currentTarget.closest('.training-compare')?.querySelector('select')?.focus({ preventScroll: true });
                clearSelection();
              }}>
                {pick({ en: 'Clear comparison', ar: 'امسح المقارنة' })}
              </button>
            )}
          </div>
          {selected.length === 2 && (
            <div className="training-compare-results">
              {selected.map((program) => (
                <article key={program.slug} className="training-compare-card">
                  <h4>{pick(program.title)}</h4>
                  <dl>
                    {[
                      [pick({ en: 'Level', ar: 'المستوى' }), pick(program.level)],
                      [pick({ en: 'Equipment', ar: 'المعدات' }), pick(program.equipment)?.join?.(' · ')],
                      [pick({ en: 'Focus', ar: 'التركيز' }), pick(program.outcomes)?.slice?.(0, 3).join?.(' · ')],
                    ].filter(([, value]) => value).map(([label, value]) => (
                      <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
                    ))}
                  </dl>
                  <ul className="training-compare-prices">
                    {comparisonPrices(program, duration).map((item) => (
                      <li key={item.id}>
                        <Link to={trainingDetailPath(program, item.id)}>
                          {pick(item.duration) || pick({ en: 'Program details', ar: 'تفاصيل البرنامج' })}
                          <Price amount={item.price} />
                        </Link>
                      </li>
                    ))}
                  </ul>
                  <Link className="link-btn" to={trainingDetailPath(program, comparisonPrices(program, duration).length === 1 ? comparisonPrices(program, duration)[0].id : null)}>
                    {pick({ en: 'View program', ar: 'عرض البرنامج' })}
                  </Link>
                </article>
              ))}
            </div>
          )}
        </>
      ) : (
        <p role="status">{pick({
          en: 'Fewer than two programs match. Change or clear the filters to compare.',
          ar: 'أقل من برنامجين يطابقوا الفلاتر. غيّر الفلاتر أو امسحها للمقارنة.',
        })}</p>
      )}
    </section>
  );
}
function otherSelected(pair, index, slug) {
  return pair[index === 0 ? 1 : 0]?.slug === slug;
}

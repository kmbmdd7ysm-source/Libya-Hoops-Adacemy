import { useSearchParams } from 'react-router-dom';
import { useLanguage } from '../context/LanguageContext';
import Seo from '../components/common/Seo';
import SizeGuideTable from '../components/shop/SizeGuideTable';
import ServiceHeading from '../components/common/ServiceHeading';
import SizeGuideUnits, { useSizeGuideUnit } from '../components/shop/SizeGuideUnits';
import { sizeGuides, sizeUnitNote } from '../data/sizeGuide';

export default function SizeGuidePage() {
  const { t, pick } = useLanguage();

  const [unit, chooseUnit] = useSizeGuideUnit();
  const [params, setParams] = useSearchParams();
  const guideKey = params.get('guide');
  const selected =
    guideKey === 'all' ? null : sizeGuides.find((guide) => guide.key === guideKey) || sizeGuides[0];
  return (
    <>
      <Seo title={t.sizeGuide.title} description={t.sizeGuide.sub} path="/size-guide" />
      <ServiceHeading title={t.sizeGuide.title} />
      <section className="service-section guide-page">
        <div className="container size-guide-layout">
          <div className="guide-tools">
            <label className="guide-picker">
              <span>{pick({ en: 'Garment type', ar: 'نوع القطعة' })}</span>
              <select
                aria-controls="guide-tables"
                value={selected?.key || 'all'}
                onChange={(e) => {
                  const next = new URLSearchParams(params);
                  next.set('guide', e.target.value);
                  setParams(next, { preventScrollReset: true });
                }}
              >
                <option value="all">{t.common.all}</option>
                {sizeGuides.map((guide) => (
                  <option key={guide.key} value={guide.key}>
                    {pick(guide.title)}
                  </option>
                ))}
              </select>
            </label>
            <SizeGuideUnits unit={unit} onChange={chooseUnit} />
          </div>
          <p className="size-guide-note">{pick(sizeUnitNote)}</p>
          <div id="guide-tables">
            {(selected ? [selected] : sizeGuides).map((g) => (
              <div key={g.key} className="size-guide-block">
                <h2>{pick(g.title)}</h2>
                {g.note && <p className="size-guide-note">{pick(g.note)}</p>}
                <SizeGuideTable guide={g} unit={unit} />
              </div>
            ))}
          </div>
        </div>
      </section>
    </>
  );
}

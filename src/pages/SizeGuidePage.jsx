import { useSearchParams } from 'react-router-dom';
import { useLanguage } from '../context/LanguageContext';
import Seo from '../components/common/Seo';
import SizeGuideTable from '../components/shop/SizeGuideTable';
import PageHero from '../components/common/PageHero';
import Breadcrumbs from '../components/common/Breadcrumbs';
import { sizeGuides, sizeUnitNote } from '../data/sizeGuide';

export default function SizeGuidePage() {
  const { t, pick } = useLanguage();

  const [params, setParams] = useSearchParams();
  const guideKey = params.get('guide');
  const selected =
    guideKey === 'all' ? null : sizeGuides.find((guide) => guide.key === guideKey) || sizeGuides[0];
  return (
    <>
      <Seo title={t.sizeGuide.title} description={t.sizeGuide.sub} path="/size-guide" />
      <PageHero title={t.sizeGuide.title} />
      <div className="container">
        <Breadcrumbs items={[{ label: t.sizeGuide.title }]} />
      </div>

      <section className="section">
        <div className="container size-guide-layout">
          <p className="notice notice--muted">{pick(sizeUnitNote)}</p>
          <label className="guide-picker">
            <span>{pick({ en: 'Garment type', ar: 'نوع القطعة' })}</span>
            <select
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
          {(selected ? [selected] : sizeGuides).map((g) => (
            <div key={g.key} className="size-guide-block">
              <h2 className="section-title">{pick(g.title)}</h2>
              <SizeGuideTable guide={g} />
            </div>
          ))}
        </div>
      </section>
    </>
  );
}

import { useParams, Link } from 'react-router-dom';
import { useLanguage } from '../context/LanguageContext';
import { breadcrumbSchema } from '../utils/breadcrumbSchema';
import Seo from '../components/common/Seo';
import { courseSchema } from '../components/common/structuredData';
import Breadcrumbs from '../components/common/Breadcrumbs';
import SmartImage from '../components/common/SmartImage';
import ShareButtons from '../components/common/ShareButtons';
import Icon from '../components/icons/Icon';
import ProgramCard from '../components/programs/ProgramCard';
import { getProgram, relatedPrograms } from '../data/programs';
import NotFoundPage from './NotFoundPage';

export default function ProgramDetailPage() {
  const { slug } = useParams();
  const { t, pick } = useLanguage();
  const program = getProgram(slug);

  if (!program) return <NotFoundPage />;

  const crumbs = [{ label: t.programs.title, to: '/programs' }, { label: pick(program.name) }];
  const related = relatedPrograms(program);

  // List fields are stored as { en: [...], ar: [...] }; pick() returns the localized array.
  const renderList = (title, field, expanded = false) => {
    const arr = pick(field);
    if (!Array.isArray(arr) || arr.length === 0) return null;
    return (
      <details className="practice-details" open={expanded}>
        <summary>
          <span>{title}</span>
          <Icon name="chevron" size={20} />
        </summary>
        <ul className="tick-list">
          {arr.map((x, i) => (
            <li key={i}>{x}</li>
          ))}
        </ul>
      </details>
    );
  };

  const facts = [
    program.ages && { label: t.programs.ages, value: pick(program.ages) },
    program.level && { label: t.programs.level, value: pick(program.level) },

    program.location && { label: t.programs.location, value: pick(program.location) },
  ].filter(Boolean);

  const jsonLd = [
    courseSchema(pick(program.name), pick(program.summary)),
    breadcrumbSchema(t.nav.home, crumbs),
  ];

  return (
    <>
      <Seo
        title={pick(program.name)}
        description={pick(program.summary)}
        path={`/programs/${program.slug}`}
        image={program.image}
        jsonLd={jsonLd}
      />
      <div className="container">
        <Breadcrumbs items={crumbs} />
      </div>

      <section className="section detail-hero academy-profile-detail">
        <div className="container detail-hero-grid">
          <div className="detail-media">
            <SmartImage
              src={program.image}
              width={1312}
              height={816}
              alt={pick(program.name)}
              eager
              className="detail-image"
            />
          </div>
          <div className="detail-intro">
            <h1 className="detail-title">{pick(program.name)}</h1>
            <p className="lead">{pick(program.summary)}</p>
            {facts.length > 0 && (
              <dl className="fact-list">
                {facts.map((f, i) => (
                  <div key={i} className="fact">
                    <dt>{f.label}</dt>
                    <dd>{f.value}</dd>
                  </div>
                ))}
              </dl>
            )}
            <div className="detail-cta">
              <span className="inquiry-tag">
                {pick({
                  en: 'On-court registration isn’t open yet.',
                  ar: 'التسجيل الحضوري ما فتحش بعد.',
                })}
              </span>
              <Link to="/online-training" className="btn-primary block">
                {t.nav.onlineTraining}
              </Link>
              <Link
                className="academy-text-link"
                to={`/contact?type=program&program=${program.slug}`}
              >
                {pick({ en: 'Ask about this program', ar: 'استفسر عن هذا البرنامج' })}
              </Link>
            </div>
            <ShareButtons
              title={pick(program.name)}
              text={pick(program.summary)}
              label={t.common.share}
            />
          </div>
        </div>
      </section>

      <section className="section">
        <div className="container detail-body">
          <div className="detail-copy">
            <h2 className="academy-subtitle">{t.programs.overview}</h2>
            <p>{pick(program.description)}</p>
          </div>
          <div className="practice-breakdown">
            {renderList(t.programs.skills, program.skills, true)}
            {renderList(t.programs.objectives, program.objectives)}
            {renderList(t.programs.included, program.included)}
          </div>
        </div>
      </section>

      {related.length > 0 && (
        <section className="section section--muted">
          <div className="container">
            <h2 className="academy-subtitle">{t.programs.related}</h2>
            <div className="card-grid card-grid--3">
              {related.map((p) => (
                <ProgramCard key={p.id} program={p} />
              ))}
            </div>
          </div>
        </section>
      )}
    </>
  );
}

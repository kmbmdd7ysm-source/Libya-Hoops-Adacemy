import { Link } from 'react-router-dom';
import { useLanguage } from '../context/LanguageContext';
import { useCatalogParams } from '../hooks/useCatalogParams';
import Seo from '../components/common/Seo';
import AcademyHero from '../components/academy/AcademyHero';
import ProgramCard from '../components/programs/ProgramCard';
import EmptyState from '../components/common/EmptyState';
import { enabledPrograms } from '../data/programs';

const groups = [
  {
    id: 'development',
    label: { en: 'Player development', ar: 'تطوير اللاعبين' },
    slugs: ['youth-development', 'player-development', 'elite-player-development'],
  },
  {
    id: 'groups',
    label: { en: 'Individual & team', ar: 'فردي وجماعي' },
    slugs: ['private-training', 'small-group-training', 'team-training'],
  },
  {
    id: 'skills',
    label: { en: 'Skills & performance', ar: 'المهارات والأداء' },
    slugs: ['shooting-lab', 'guard-development', 'big-man-development', 'athletic-performance'],
  },
  {
    id: 'seasonal',
    label: { en: 'Seasons & camps', ar: 'المواسم والمعسكرات' },
    slugs: ['seasonal-academy-membership', 'camps-and-clinics'],
  },
];

export default function ProgramsPage() {
  const { t, pick } = useLanguage();
  const [params, setParams] = useCatalogParams();
  const list = enabledPrograms();
  const options = groups.filter((g) => list.some((p) => g.slugs.includes(p.slug)));
  const active = options.find((g) => g.id === params.get('group'));
  const shown = active ? list.filter((p) => active.slugs.includes(p.slug)) : list;
  const preview = pick({
    en: 'Explore the on-court programs. In-person registration has yet to open.',
    ar: 'تعرّف على برامج الملعب. التسجيل الحضوري ما فتحش توا.',
  });
  function select(id) {
    const next = new URLSearchParams(params);
    if (id) next.set('group', id);
    else next.delete('group');
    setParams(next, { replace: true, preventScrollReset: true });
  }
  return (
    <>
      <Seo title={t.programs.title} description={preview} path="/programs" />
      <AcademyHero
        scene="programs"
        image="/images/programs/guard-development.webp"
        title={pick({ en: 'On-court programs', ar: 'برامج الملعب' })}
        description={preview}
      >
        <Link to="/online-training" className="academy-text-link">
          {t.nav.onlineTraining}
        </Link>
      </AcademyHero>
      <section className="section academy-court-index">
        <div className="container">
          <div className="court-program-groups" role="group" aria-label={t.programs.title}>
            <button type="button" aria-pressed={!active} onClick={() => select('')}>
              {t.common.all}
            </button>
            {options.map((g) => (
              <button
                key={g.id}
                type="button"
                aria-pressed={active?.id === g.id}
                onClick={() => select(g.id)}
              >
                {pick(g.label)}
              </button>
            ))}
          </div>
          {shown.length ? (
            <div className="card-grid card-grid--3">
              {shown.map((program, i) => (
                <ProgramCard key={program.id} program={program} eager={i < 2} />
              ))}
            </div>
          ) : (
            <EmptyState
              message={t.programs.empty}
              action={{ label: t.nav.onlineTraining, to: '/online-training' }}
            />
          )}
        </div>
      </section>
    </>
  );
}

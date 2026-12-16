import { useLanguage } from '../context/LanguageContext';
import { useCatalogParams } from '../hooks/useCatalogParams';
import Seo from '../components/common/Seo';
import ReleaseHero from '../components/academy/ReleaseHero';
import { releaseArt, releaseCopy } from '../data/sectionReleases';
import ProgramCard from '../components/programs/ProgramCard';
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
  const preview = pick(list.length ? releaseCopy.programs.description : releaseCopy.programs.empty);
  function select(id) {
    const next = new URLSearchParams(params);
    if (id) next.set('group', id);
    else next.delete('group');
    setParams(next, { replace: true, preventScrollReset: true });
  }
  return (
    <>
      <Seo
        title={pick(releaseCopy.programs.title)}
        description={pick(releaseCopy.programs.status) + '. ' + preview}
        path="/programs"
        image={releaseArt.programs.src}
      />
      <ReleaseHero
        art={releaseArt.programs}
        title={releaseCopy.programs.title}
        description={preview}
        status={releaseCopy.programs.status}
        primary={
          list.length
            ? { to: '#court-programs', label: { en: 'Explore the programs', ar: 'اكتشف البرامج' } }
            : { to: '/online-training', label: t.nav.onlineTraining }
        }
        secondary={
          list.length
            ? { to: '/online-training', label: t.nav.onlineTraining }
            : { to: '/contact?type=program', label: t.common.contactUs }
        }
      />
      {list.length > 0 && (
        <section
          className="section academy-court-index"
          id="court-programs"
          aria-label={t.programs.title}
          tabIndex={-1}
        >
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

            <div className="card-grid card-grid--3">
              {shown.map((program, i) => (
                <ProgramCard key={program.id} program={program} eager={i < 2} />
              ))}
            </div>
          </div>
        </section>
      )}
    </>
  );
}

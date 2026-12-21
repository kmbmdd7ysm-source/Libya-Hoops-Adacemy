import { Link } from 'react-router-dom';
import { useLanguage } from '../context/LanguageContext';
import Seo from '../components/common/Seo';
import ReleasePreview from '../components/academy/ReleasePreview';
import ReleaseHero from '../components/academy/ReleaseHero';
import { releaseArt, releaseCopy } from '../data/sectionReleases';
import AcademyHero from '../components/academy/AcademyHero';
import CoachCard from '../components/coaches/CoachCard';
import { availableCoaches } from '../data/coaches';

export default function CoachesPage() {
  const { t, pick } = useLanguage();
  const coaches = availableCoaches();
  const hasContent = Boolean(coaches.length);
  const description = hasContent ? t.coaches.sub : pick(releaseCopy.coaches.description);
  return (
    <>
      <Seo
        title={t.coaches.title}
        description={hasContent ? description : pick(releaseCopy.soon) + '. ' + description}
        path="/coaches"
        image={releaseArt.coaches.src}
      />
      {!hasContent ? (
        <>
          <ReleaseHero
            art={releaseArt.coaches}
            title={releaseCopy.coaches.title}
            description={description}
            primary={{ to: '/online-training', label: t.nav.onlineTraining }}
            secondary={{
              to: '/contact?type=coaching',
              label: { en: 'Ask about coaching', ar: 'استفسر عن التدريب' },
            }}
          />
          <ReleasePreview
            title={{ en: 'On-court coaching', ar: 'أساليب التدريب في الملعب' }}
            slugs={['private-training', 'small-group-training', 'team-training']}
            more={{ to: '/programs', label: { en: 'All programs', ar: 'كل البرامج' } }}
          />
        </>
      ) : (
        <AcademyHero
          scene="coaches"
          image="/images/programs/player-development.webp"
          title={t.coaches.title}
          description={description}
        >
          <Link className="academy-text-link" to="/contact?type=coaching">
            {pick({ en: 'Ask about coaching', ar: 'استفسر عن التدريب' })}
          </Link>
          <Link className="academy-text-link" to="/programs">
            {pick({ en: 'On-court programs', ar: 'برامج الملعب' })}
          </Link>
          <Link className="academy-text-link" to="/online-training">
            {t.nav.onlineTraining}
          </Link>
        </AcademyHero>
      )}
      {coaches.length > 0 && (
        <section className="section">
          <div className="container card-grid card-grid--4">
            {coaches.map((coach) => (
              <CoachCard key={coach.slug} coach={coach} />
            ))}
          </div>
        </section>
      )}
    </>
  );
}

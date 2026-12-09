import { Link } from 'react-router-dom';
import { useLanguage } from '../context/LanguageContext';
import Seo from '../components/common/Seo';
import AcademyHero from '../components/academy/AcademyHero';
import CoachCard from '../components/coaches/CoachCard';
import { availableCoaches } from '../data/coaches';

export default function CoachesPage() {
  const { t, pick } = useLanguage();
  const coaches = availableCoaches();
  const description = coaches.length
    ? t.coaches.sub
    : pick({
        en: 'Coach profiles will appear here when the academy confirms its roster.',
        ar: 'ننشر أسماء المدربين وسيرهم هنا بعد ما تتأكد القائمة.',
      });
  return (
    <>
      <Seo title={t.coaches.title} description={description} path="/coaches" />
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

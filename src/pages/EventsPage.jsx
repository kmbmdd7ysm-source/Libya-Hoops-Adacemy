import { Link } from 'react-router-dom';
import { useLanguage } from '../context/LanguageContext';
import Seo from '../components/common/Seo';
import ReleasePreview from '../components/academy/ReleasePreview';
import ReleaseHero from '../components/academy/ReleaseHero';
import { releaseArt, releaseCopy } from '../data/sectionReleases';
import AcademyHero from '../components/academy/AcademyHero';
import EventCard from '../components/events/EventCard';
import { upcomingEvents, pastEvents, publishedEvents, isEventEnded } from '../data/events';

export default function EventsPage() {
  const { t, pick } = useLanguage();
  const upcoming = upcomingEvents();
  const past = pastEvents();
  const announced = publishedEvents().filter((event) => event.comingSoon && !isEventEnded(event));
  const hasContent = Boolean(upcoming.length || past.length || announced.length);
  const description = hasContent ? t.events.sub : pick(releaseCopy.events.description);
  return (
    <>
      <Seo
        title={t.events.title}
        description={hasContent ? description : pick(releaseCopy.soon) + '. ' + description}
        path="/events"
        image={releaseArt.events.src}
      />
      {!hasContent ? (
        <>
          <ReleaseHero
            art={releaseArt.events}
            title={releaseCopy.events.title}
            description={description}
            primary={{ to: '/online-training', label: t.nav.onlineTraining }}
            secondary={{
              to: '/contact?type=event',
              label: { en: 'Ask about events', ar: 'استفسر عن الفعاليات' },
            }}
          />
          <ReleasePreview
            title={{ en: 'Camps and clinics', ar: 'المعسكرات والحصص المتخصصة' }}
            slugs={['camps-and-clinics']}
            more={{ to: '/about', label: { en: 'About the academy', ar: 'عن الأكاديمية' } }}
          />
        </>
      ) : (
        <AcademyHero
          scene="events"
          image="/images/programs/camps.webp"
          title={t.events.title}
          description={description}
        >
          {!upcoming.length && (
            <Link className="academy-text-link" to="/contact?type=event">
              {pick({ en: 'Ask about events', ar: 'استفسر عن الفعاليات' })}
            </Link>
          )}
          <Link className="academy-text-link" to="/online-training">
            {t.nav.onlineTraining}
          </Link>
        </AcademyHero>
      )}
      {[
        [t.events.upcoming, upcoming],
        [pick({ en: 'Dates to be announced', ar: 'مواعيد تُحدّد لاحقاً' }), announced],
        [t.events.past, past],
      ]
        .filter(([, list]) => list.length)
        .map(([title, list]) => (
          <section key={title} className="section">
            <div className="container">
              <h2 className="academy-subtitle">{title}</h2>
              <div className="card-grid card-grid--3">
                {list.map((event) => (
                  <EventCard key={event.id} event={event} />
                ))}
              </div>
            </div>
          </section>
        ))}
    </>
  );
}

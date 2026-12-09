import { Link } from 'react-router-dom';
import { useLanguage } from '../context/LanguageContext';
import Seo from '../components/common/Seo';
import AcademyHero from '../components/academy/AcademyHero';
import EventCard from '../components/events/EventCard';
import { upcomingEvents, pastEvents } from '../data/events';

export default function EventsPage() {
  const { t, pick } = useLanguage();
  const upcoming = upcomingEvents();
  const past = pastEvents();
  const description = upcoming.length
    ? t.events.sub
    : pick({
        en: 'The next academy event date has yet to be confirmed. Check here for dates and registration.',
        ar: 'موعد الفعالية الجاية ما تأكّدش توا. تلقى هنا الموعد وتفاصيل التسجيل وقت الإعلان.',
      });
  return (
    <>
      <Seo title={t.events.title} description={description} path="/events" />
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
      {[
        [t.events.upcoming, upcoming],
        [t.events.past, past],
      ]
        .filter(([, list]) => list.length)
        .map(([title, list]) => (
          <section key={title} className="section">
            <div className="container">
              <h2 className="section-title">{title}</h2>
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

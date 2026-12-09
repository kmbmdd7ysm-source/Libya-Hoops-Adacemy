import { Link } from 'react-router-dom';
import { useLanguage } from '../context/LanguageContext';
import Seo from '../components/common/Seo';
import SmartImage from '../components/common/SmartImage';
import Icon from '../components/icons/Icon';
import { academyStory, storyCover } from '../data/academyStory';
import '../styles/academy-story.css';

export default function AboutPage() {
  const { t, pick } = useLanguage();
  return (
    <article className="academy-story">
      <Seo
        title={pick(academyStory.title)}
        description={pick(academyStory.description)}
        path="/about"
        image={storyCover}
      />
      <header className="story-cover">
        <SmartImage src={storyCover} alt="" eager width={1312} height={816} />
        <div className="container story-cover-type">
          <p>{pick(academyStory.title)}</p>
          <h1>
            {pick(academyStory.headline).map((line) => (
              <span key={line}>{line}</span>
            ))}
          </h1>
        </div>
      </header>
      <section className="container story-practice" aria-labelledby="story-practice-title">
        <div className="story-practice-copy">
          <h2 id="story-practice-title">{pick(academyStory.practice)}</h2>
          <p className="story-lead">{pick(academyStory.lead)}</p>
          <p>{pick(academyStory.body)}</p>
          <Link className="story-link" to="/online-training">
            {t.nav.onlineTraining}
            <Icon name="arrow" size={20} />
          </Link>
        </div>
        <SmartImage
          src="/images/programs/guard-development.webp"
          width={1312}
          height={816}
          alt={pick({
            en: 'A ball handler facing a defender in practice',
            ar: 'لاعب بالكرة يواجه مدافعاً أثناء التمرين',
          })}
        />
      </section>
      <nav className="container story-index" aria-label={pick(academyStory.links)}>
        {[
          ['/programs', { en: 'On-court training', ar: 'التدريب في الملعب' }],
          ['/coaches', { en: 'Our coaches', ar: 'مدرّبو الأكاديمية' }],
          ['/events', { en: 'Academy events', ar: 'فعاليات الأكاديمية' }],
          ['/contact', { en: 'Contact the academy', ar: 'تواصل مع الأكاديمية' }],
        ].map(([to, label]) => (
          <Link key={to} to={to}>
            {pick(label)}
            <Icon name="arrow" size={21} />
          </Link>
        ))}
      </nav>
    </article>
  );
}

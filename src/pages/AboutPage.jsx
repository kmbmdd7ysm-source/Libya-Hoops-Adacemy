import { Link } from 'react-router-dom';
import { useLanguage } from '../context/LanguageContext';
import Seo from '../components/common/Seo';
import AcademyHero from '../components/academy/AcademyHero';

export default function AboutPage() {
  const { t } = useLanguage();
  const chapters = [
    [t.about.whyTitle, t.about.whyText],
    [t.about.missionTitle, t.about.missionText],
    [t.about.visionTitle, t.about.visionText],
    [t.about.philosophyTitle, t.about.philosophyText],
  ];
  return (
    <>
      <Seo title={t.about.title} description={t.about.whoText} path="/about" />
      <AcademyHero
        scene="about"
        image="/images/programs/youth-development.webp"
        title={t.about.title}
        description={t.about.whoText}
      >
        <Link className="academy-text-link" to="/online-training">
          {t.nav.onlineTraining}
        </Link>
        <Link className="academy-text-link" to="/programs">
          {t.nav.programs}
        </Link>
      </AcademyHero>
      <section className="section">
        <div className="container academy-chapters">
          {chapters.map(([title, copy]) => (
            <article key={title}>
              <h2>{title}</h2>
              <p>{copy}</p>
            </article>
          ))}
        </div>
      </section>
      <section className="section academy-values">
        <div className="container">
          <h2 className="section-title">{t.about.valuesTitle}</h2>
          <dl>
            {t.about.values.map(([title, copy]) => (
              <div key={title}>
                <dt>{title}</dt>
                <dd>{copy}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>
      <section className="section">
        <div className="container academy-chapters">
          {[
            [t.about.communityTitle, t.about.communityText],
            [t.about.globalTitle, t.about.globalText],
          ].map(([title, copy]) => (
            <article key={title}>
              <h2>{title}</h2>
              <p>{copy}</p>
            </article>
          ))}
          <Link className="academy-text-link" to="/contact">
            {t.common.contactUs}
          </Link>
        </div>
      </section>
    </>
  );
}

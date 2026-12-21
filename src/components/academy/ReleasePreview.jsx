import { Link } from 'react-router-dom';
import { useLanguage } from '../../context/LanguageContext';
import { getProgram } from '../../data/programs';
import SmartImage from '../common/SmartImage';
import Icon from '../icons/Icon';

// Draw from the same enabled catalogue as the program pages. A format is a
// preview of training content, never evidence of a roster or a scheduled event.
export default function ReleasePreview({ title, slugs, more }) {
  const { pick } = useLanguage();
  const programs = slugs.map(getProgram).filter(Boolean);
  if (!programs.length) return null;
  return (
    <section className="container release-preview" aria-labelledby="release-preview-title">
      <div className="release-heading">
        <h2 id="release-preview-title">{pick(title)}</h2>
        <Link to={more.to}>
          {pick(more.label)}
          <Icon name="arrow" />
        </Link>
      </div>
      <div className="release-formats">
        {programs.map((program) => (
          <Link key={program.id} to={'/programs/' + program.slug} className="release-format">
            {programs.length > 1 && program.image && (
              <SmartImage src={program.image} width={1312} height={816} alt="" />
            )}
            <h3>
              <bdi>{pick(program.name)}</bdi>
              <Icon name="arrow" />
            </h3>
            <p>{pick(program.summary)}</p>
          </Link>
        ))}
      </div>
    </section>
  );
}

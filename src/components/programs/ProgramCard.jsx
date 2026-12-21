import Icon from '../icons/Icon';
import { Link } from 'react-router-dom';
import { useLanguage } from '../../context/LanguageContext';
import SmartImage from '../common/SmartImage';

export default function ProgramCard({ program, eager = false }) {
  const { pick } = useLanguage();
  const to = `/programs/${program.slug}`;
  return (
    <article className="program-card court-program-card" data-catalog-entry={program.id}>
      <Link
        to={to}
        className="program-card-media"
        data-catalog-link="photo"
        aria-label={pick(program.name)}
      >
        <SmartImage
          src={program.image}
          alt={pick(program.name)}
          width={1312}
          height={816}
          sizes="(min-width: 960px) 33vw, (min-width: 640px) 50vw, 100vw"
          className="program-card-img"
          eager={eager}
        />
      </Link>
      <div className="program-card-body">
        <h3 className="program-card-title">
          <Link
            to={to}
            className="program-card-link academy-card-title-link"
            data-catalog-link="name"
          >
            <bdi>{pick(program.name)}</bdi>
            <Icon name="arrow" size={19} />
          </Link>
        </h3>
        <p className="program-card-sub">{pick(program.summary)}</p>
        {(pick(program.ages) || pick(program.level)) && (
          <ul className="program-card-tags">
            {pick(program.ages) && <li>{pick(program.ages)}</li>}
            {pick(program.level) && <li>{pick(program.level)}</li>}
          </ul>
        )}
      </div>
    </article>
  );
}

import Icon from '../icons/Icon';
import { Link } from 'react-router-dom';
import { useLanguage } from '../../context/LanguageContext';
import SmartImage from '../common/SmartImage';

export default function CoachCard({ coach }) {
  const { pick } = useLanguage();
  const to = `/coaches/${coach.slug}`;
  return (
    <article className="coach-card">
      <Link to={to} className="coach-card-media" aria-label={pick(coach.name)}>
        <SmartImage
          src={coach.image}
          alt={pick(coach.name)}
          width="800"
          height="1000"
          sizes="(max-width: 700px) 92vw, (max-width: 1100px) 46vw, 31vw"
          className="coach-card-img"
        />
      </Link>
      <div className="coach-card-body">
        <h3 className="coach-card-name">
          <Link to={to} className="coach-card-link academy-card-title-link">
            {pick(coach.name)}
            <Icon name="arrow" size={19} />
          </Link>
        </h3>
        <p className="coach-card-role">{pick(coach.role)}</p>
      </div>
    </article>
  );
}

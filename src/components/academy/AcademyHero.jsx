import SmartImage from '../common/SmartImage';

export default function AcademyHero({ scene, image, title, description, children }) {
  return (
    <header className="academy-hero" data-scene={scene}>
      <div className="container academy-hero-grid">
        <div className="academy-hero-copy">
          <h1>{title}</h1>
          {description && <p>{description}</p>}
          {children && <div className="academy-hero-actions">{children}</div>}
        </div>
        <div className="academy-hero-image">
          <SmartImage
            src={image}
            alt=""
            width={1312}
            height={816}
            sizes="(min-width: 760px) 52vw, 100vw"
            eager
          />
        </div>
      </div>
    </header>
  );
}

export default function PageHero({
  title,
  description,
  image,
  position,
  compactMedia = false,
  children,
}) {
  if (!image) {
    return (
      <header className="container service-heading tool-mast">
        <h1>{title}</h1>
        {description && <p>{description}</p>}
        {children}
      </header>
    );
  }

  return (
    <header className={compactMedia ? 'contact-mast' : 'page-hero page-hero--media'}>
      <div className={compactMedia ? 'contact-mast-photo' : 'page-hero-media'} aria-hidden="true">
        <img
          src={image}
          alt=""
          width="1312"
          height="816"
          loading="eager"
          fetchPriority="high"
          decoding="async"
          style={{ objectPosition: position }}
        />
      </div>
      {!compactMedia && <div className="court-lines" aria-hidden="true" />}
      <div className={compactMedia ? 'container contact-mast-copy' : 'container page-hero-inner'}>
        <h1 className="display-title">{title}</h1>
        {description && <p className="page-description">{description}</p>}
        {children}
      </div>
    </header>
  );
}

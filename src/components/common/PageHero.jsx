/**
 * @param {{
 *   title: string,
 *   description?: string,
 *   image?: string,
 *   position?: string,
 *   children?: import('react').ReactNode
 * }} props
 */
export default function PageHero({ title, description, image, position, children }) {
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
    <header className="page-hero page-hero--media">
      <div className="page-hero-media" aria-hidden="true">
        <img
          src={image}
          alt=""
          width="1312"
          height="816"
          loading="eager"
          fetchpriority="high"
          decoding="async"
          style={{ objectPosition: position }}
        />
      </div>
      <div className="court-lines" aria-hidden="true" />
      <div className="container page-hero-inner">
        <h1 className="display-title">{title}</h1>
        {description && <p className="page-description">{description}</p>}
        {children}
      </div>
    </header>
  );
}

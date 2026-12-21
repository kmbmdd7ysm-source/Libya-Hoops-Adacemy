import { useLanguage } from '../../context/LanguageContext';
import Accordion from '../common/Accordion';

function ProgramList({ title, items, inline = false }) {
  return (
    <div className="detail-list-block">
      <h2>{title}</h2>
      <ul className={inline ? 'training-points' : 'lesson-list'}>
        {items.map((item, index) => (
          <li key={index}>{item}</li>
        ))}
      </ul>
    </div>
  );
}

export default function TrainingOverview({ program, resources }) {
  const { pick, t } = useLanguage();
  const list = (field) => {
    const items = pick(field);
    return Array.isArray(items) ? items.filter(Boolean) : [];
  };
  const description = pick(program.description);
  const overview =
    program.marketingCaption && description !== pick(program.marketingCaption) && description;
  const highlights = list(program.programHighlights);
  const goals = list(program.outcomes);
  const audience = pick(program.forWho);
  const included = program.sourceDocument ? [] : list(resources);
  const showInfo = Boolean(
    overview || highlights.length || goals.length || audience || included.length,
  );

  const modules = [];
  const outline = [];
  for (const mod of program.curriculum || []) {
    const title = pick(mod.title);
    if (!title) continue;
    const lessons = list(mod.lessons);
    if (!lessons.length) {
      outline.push(title);
      continue;
    }
    modules.push({
      title,
      content: (
        <ul className="lesson-list">
          {lessons.map((lesson, index) => (
            <li key={index}>{lesson}</li>
          ))}
        </ul>
      ),
    });
  }

  // The catalog provides lesson outlines first and only a preview for later phases.
  for (const phase of program.phasePreview || []) {
    modules.push({
      title: `${pick({ en: 'Phase', ar: 'المرحلة' })} ${phase.phase} · ${pick(phase.title)}`,
      content: <p>{pick(phase.days)}</p>,
    });
  }

  const showCurriculum = modules.length > 0 || outline.length > 0;
  if (!showInfo && !showCurriculum) return null;
  return (
    <section className="academy-plan-body">
      <div className="container detail-body">
        {showInfo && (
          <div className="detail-lists">
            {overview && (
              <div className="detail-list-block">
                <h2 className="training-section-heading">
                  {pick({ en: 'Program overview', ar: 'عن البرنامج' })}
                </h2>
                <p>{overview}</p>
              </div>
            )}
            {highlights.length > 0 && (
              <ProgramList
                title={pick({ en: 'Program highlights', ar: 'مميزات البرنامج' })}
                items={highlights}
              />
            )}
            {goals.length > 0 && <ProgramList title={t.training.outcomes} items={goals} inline />}
            {audience && (
              <div className="detail-list-block">
                <h2>{t.training.forWho}</h2>
                <p>{audience}</p>
              </div>
            )}
            {included.length > 0 && (
              <ProgramList title={t.training.included} items={included} inline />
            )}
          </div>
        )}
        {showCurriculum && (
          <div className="detail-copy">
            <h2 className="training-section-heading">{t.training.curriculum}</h2>
            {modules.length > 0 && (
              <Accordion
                key={program.id}
                items={modules}
                defaultOpen={modules.length <= 3 ? [0] : []}
              />
            )}
            {outline.length > 0 && (
              <ul className="academy-outline">
                {outline.map((title) => (
                  <li key={title}>
                    <bdi>{title}</bdi>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

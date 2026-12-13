import { onlineTraining } from '../src/data/onlineTraining.js';
import { enabledPrograms } from '../src/data/programs.js';
import { publishedEvents } from '../src/data/events.js';
import { eventPublicId } from '../src/utils/eventRegistration.js';

const programIds = new Map([
  ...enabledPrograms().map(
    /** @returns {[string, string]} */ (p) => [p.slug, 'LHA-PROGRAM-' + p.id.toUpperCase()],
  ),
  ...onlineTraining
    .filter((p) => p.available !== false)
    .map(
      /** @returns {[string, string]} */ (p) => [
        'online/' + p.slug,
        'LHA-ONLINE-' + p.id.toUpperCase(),
      ],
    ),
]);

export function inquiryCatalogReference(type, program, event) {
  if (type === 'program' && programIds.has(program))
    return { programPublicId: programIds.get(program) };
  if (type === 'event') {
    const match = publishedEvents().find((e) => e.slug === event);
    const id = match && eventPublicId(match.centerVisionPublicId || match.id);
    if (id) return { eventPublicId: id };
  }
  return {};
}

import { describe, expect, it } from 'vitest';
import { events, isEventEnded } from '../src/data/events';
import { getSearchSuggestions, searchSite } from '../src/utils/search';
import { onlineTraining, suppliedTrainingPrograms } from '../src/data/onlineTraining.js';
import {
  trainingDurationIds,
  trainingOption,
  trainingSelection,
  trainingGoal,
  matchesTraining,
  listedPrices,
  findTrainingOptionForDuration,
  trainingDetailPath,
} from '../src/data/trainingDiscovery.js';

const find = (slug) => onlineTraining.find((program) => program.slug === slug);

describe('online training uses exact source duration/price options', () => {
  it('maps only real multi-length options', () => {
    expect(trainingDurationIds(find('bodyweight-work'))).toEqual(['1m', '3m', '6m']);
    expect(listedPrices(find('bodyweight-work')).map((item) => item.price)).toEqual([15, 40, 65]);
    expect(trainingDurationIds(find('full-body-strength'))).toEqual(['1m', '3m', '6m']);
    expect(listedPrices(find('full-body-strength')).map((item) => item.price)).toEqual([
      20, 50, 100,
    ]);
    expect(trainingDurationIds(find('vert-code-elite'))).toEqual(['1m', '12m']);
    expect(listedPrices(find('vert-code-elite')).map((item) => item.price)).toEqual([25, 280]);
  });
  it('does not invent longer tiers for a 4-week skill plan', () => {
    const program = find('complete-ball-handling');
    expect(trainingDurationIds(program)).toEqual(['4w']);
    expect(matchesTraining(program, 'skills', '3m')).toBe(false);
    expect(matchesTraining(program, 'skills', '4w')).toBe(true);
  });
  it('preserves all 10 original sellable systems', () => {
    expect(onlineTraining.filter((item) => item.available !== false)).toHaveLength(10);
    for (const program of onlineTraining.filter((item) => item.available !== false)) {
      expect(program.price).toBeGreaterThan(0);
      expect(trainingGoal(program)).toMatch(/performance|strength|skills/);
    }
  });
  it('links a filtered tier to its exact validated detail link', () => {
    const program = find('bodyweight-work');
    expect(findTrainingOptionForDuration(program, '3m')).toMatchObject({
      id: 'three-months',
      price: 40,
    });
    expect(findTrainingOptionForDuration(program, 'all')).toBeNull();
    expect(findTrainingOptionForDuration(program, '12m')).toBeNull();
    expect(trainingDetailPath(program, 'three-months')).toBe(
      '/online-training/bodyweight-work?plan=three-months',
    );
    expect(trainingDetailPath(program, 'annual')).toBe('/online-training/bodyweight-work');
    expect(trainingDetailPath(find('complete-ball-handling'), 'three-months')).toBe(
      '/online-training/complete-ball-handling',
    );
  });

  it('protects all five supplied previews from accidental release', () => {
    expect(suppliedTrainingPrograms).toHaveLength(5);
    for (const program of suppliedTrainingPrograms) {
      expect(program.available).toBe(false);
      expect(program.price).toBeNull();
      expect(matchesTraining(program, 'all', 'all')).toBe(false);
    }
  });
});

describe('facts belong to the selected purchase period', () => {
  it('distinguishes monthly access from the full annual Flight system', () => {
    const flight = find('vert-code-elite');
    expect(trainingSelection(flight, trainingOption(flight, 'monthly'))).toMatchObject({
      price: 25,
      sessions: undefined,
    });
    expect(trainingSelection(flight, trainingOption(flight, 'annual'))).toMatchObject({
      price: 280,
      sessions: 260,
    });
    expect(trainingOption(flight, 'obsolete').id).toBe('monthly');
  });
  it('uses the selected Build resources and keeps fixed-duration session totals', () => {
    const build = find('full-body-strength');
    expect(trainingSelection(build, trainingOption(build, 'one-month')).resources.en).toEqual([]);
    expect(trainingSelection(build, trainingOption(build, 'three-months')).resources.en).toEqual([
      '3-month track',
    ]);
    expect(trainingSelection(find('full-week-legs'), null)).toMatchObject({
      price: 55,
      sessions: 24,
    });
  });
});

it('search results and suggestions exclude unpublished events, and closed registration keeps its date', () => {
  const unconfirmed = events.find((e) => !e.verified);
  expect(searchSite(unconfirmed.title.en).events).not.toContain(unconfirmed);
  expect(getSearchSuggestions(unconfirmed.title.en).some((item) => item.item === unconfirmed)).toBe(
    false,
  );
  const future = { status: 'closed', startDate: '2027-03-02', endDate: '2027-03-05' };
  expect(isEventEnded(future, '2027-03-03')).toBe(false);
  expect(isEventEnded(future, '2027-03-06')).toBe(true);
});

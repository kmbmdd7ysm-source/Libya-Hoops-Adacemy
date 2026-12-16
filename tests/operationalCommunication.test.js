import { it, expect } from 'vitest';
import { onlineTraining } from '../src/data/onlineTraining';
import { faqCategories } from '../src/data/faqs';
import { legal } from '../src/data/legal';
import { suppliedTrainingCatalog } from '../src/data/suppliedTrainingCatalog';

it('describes Flight without guessing the number of stages or renumbering the supplied preview', () => {
  const flight = onlineTraining.find(({ id }) => id === 'ot10');
  const source = suppliedTrainingCatalog.find(({ id }) => id === flight.slug);
  expect(flight.phasePreview.map((x) => x.phase)).toEqual(source.verifiedPhases);
  expect(flight.curriculum[0].title).toMatchObject({
    en: expect.stringContaining('Phase 1'),
    ar: expect.stringContaining('المرحلة 1'),
  });
  expect(flight.description.en).not.toMatch(/(?:four|eight|\d+) (?:progressive )?phases/i);
  expect(flight.description.ar).not.toMatch(/(?:أربع|ثماني|[\d٠-٩]+) مراحل/);
});
it('communicates the Libya cash policy and activation without promising payment, an email or a lifetime', () => {
  const category = (key) => faqCategories.find((x) => x.key === key).items.map((x) => x.a);
  const payment = category('payments');
  expect(payment[0].en).toMatch(/cash.*training.*Libya/i);
  expect(payment[0].ar).toMatch(/نقد.*التدريب.*ليبيا/);
  expect(category('onlineTraining')[0].en).toMatch(/payment.*activation/);
  expect(category('onlineTraining')[0].ar).toMatch(/الدفع.*تفعيل/);
  expect(JSON.stringify([category('registration'), payment, legal, onlineTraining])).not.toMatch(
    /hosted checkout|دفع مستضافة|third-party payment processor|معالج دفع|delivered immediately|المحتوى الرقمي فوراً|lifetime access|وصول مدى الحياة|registration in your bag|تسجيلك في الحقيبة/i,
  );
});

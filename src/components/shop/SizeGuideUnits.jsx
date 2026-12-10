import { useId, useState } from 'react';
import { useLanguage } from '../../context/LanguageContext';

const storageKey = 'lha-size-guide-unit';

export function useSizeGuideUnit() {
  const [unit, setUnit] = useState(() => {
    try {
      return sessionStorage.getItem(storageKey) === 'in' ? 'in' : 'cm';
    } catch {
      return 'cm';
    }
  });
  function choose(next) {
    setUnit(next);
    try {
      sessionStorage.setItem(storageKey, next);
    } catch {
      /* The selection still works for this view. */
    }
  }
  return [unit, choose];
}

export default function SizeGuideUnits({ unit, onChange }) {
  const { pick } = useLanguage();
  const name = useId();
  return (
    <fieldset className="guide-units">
      <legend>{pick({ en: 'Measurement unit', ar: 'وحدة القياس' })}</legend>
      {[
        ['cm', { en: 'cm', ar: 'سم' }],
        ['in', { en: 'inches', ar: 'بوصة' }],
      ].map(([value, label]) => (
        <label key={value}>
          <input
            type="radio"
            name={name}
            value={value}
            checked={unit === value}
            onChange={() => onChange(value)}
          />
          <span>{pick(label)}</span>
        </label>
      ))}
    </fieldset>
  );
}

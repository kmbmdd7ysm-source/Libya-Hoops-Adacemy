import { useId } from 'react';
import { useLanguage } from '../../context/LanguageContext';

export function sizeLabel(size, pick) {
  return size === 'One Size' || size === 'OS' ? pick({ en: 'One size', ar: 'مقاس واحد' }) : size;
}

export function ColorDot({ color }) {
  return (
    <span className="swatch-dot" data-color={color.key} style={{ backgroundColor: color.hex }} />
  );
}

// Sold-out colours can still be previewed. Keep the colour name stable for
// keyboard users and announce availability separately from selection.
export function ColorSwatch({ color, unavailable, ...controls }) {
  const { t, pick } = useLanguage();
  const statusId = useId();
  const name = pick(color.name);
  return (
    <button
      type="button"
      {...controls}
      data-unavailable={unavailable}
      aria-label={name}
      aria-describedby={unavailable ? statusId : undefined}
      title={unavailable ? name + ' · ' + t.badge.soldOut : name}
    >
      <ColorDot color={color} />
      {unavailable && (
        <span hidden id={statusId}>
          {t.badge.soldOut}
        </span>
      )}
    </button>
  );
}

function radioKeys(event) {
  if (!['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key))
    return;
  const options = [...event.currentTarget.querySelectorAll('button:enabled')];
  const index = options.indexOf(event.target);
  if (index < 0) return;
  event.preventDefault();
  const rtl = getComputedStyle(event.currentTarget).direction === 'rtl';
  const forward = event.key === 'ArrowDown' || event.key === (rtl ? 'ArrowLeft' : 'ArrowRight');
  const next =
    event.key === 'Home'
      ? 0
      : event.key === 'End'
        ? options.length - 1
        : (index + (forward ? 1 : -1) + options.length) % options.length;
  options[next].focus();
  options[next].click();
}

// Colour swatches + size pills with per-variant availability awareness.
export function ColorSelector({ colors, value, onChange, unavailable = null }) {
  const { t, pick } = useLanguage();
  if (!colors?.length) return null;
  return (
    <div className="variant-group">
      <span className="variant-label" aria-live="polite">
        {t.common.color}
        {value ? ` · ${pick(colors.find((c) => c.key === value)?.name)}` : ''}
      </span>
      {colors.length > 1 && (
        <div
          className="swatch-row"
          role="radiogroup"
          tabIndex={-1}
          onKeyDown={radioKeys}
          aria-label={t.a11y.selectColor}
        >
          {colors.map((c) => (
            <ColorSwatch
              key={c.key}
              color={c}
              unavailable={unavailable?.(c.key)}
              role="radio"
              aria-checked={value === c.key}
              tabIndex={(value || colors[0]?.key) === c.key ? 0 : -1}
              className={`swatch${value === c.key ? ' selected' : ''}`}
              onClick={() => onChange(c.key)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export function SizeSelector({ sizes, value, onChange, stockFor }) {
  const { t, pick } = useLanguage();
  if (!sizes || (sizes.length === 1 && sizes[0] === 'OS')) return null;
  const available = sizes.filter((size) => !stockFor || stockFor(size) > 0);
  const focusableSize = available.includes(value) ? value : available[0];
  return (
    <div className="variant-group size-selector-group">
      <div
        className="size-row"
        role="radiogroup"
        tabIndex={-1}
        onKeyDown={radioKeys}
        aria-label={t.a11y.selectSize}
      >
        {sizes.map((s) => {
          const outOfStock = !available.includes(s);
          const label = sizeLabel(s, pick);
          const accessibleLabel = outOfStock
            ? pick({ en: `${label} unavailable`, ar: `${label} غير متوفر` })
            : label;
          return (
            <button
              key={s}
              type="button"
              role="radio"
              aria-checked={value === s}
              tabIndex={focusableSize === s ? 0 : -1}
              disabled={outOfStock}
              aria-label={accessibleLabel}
              title={outOfStock ? accessibleLabel : undefined}
              className={`size-pill${value === s ? ' selected' : ''}${outOfStock ? ' out' : ''}`}
              onClick={() => onChange(s)}
            >
              {label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

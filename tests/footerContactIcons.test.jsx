import { readFileSync } from 'node:fs';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import Footer from '../src/components/layout/Footer';
import { LanguageProvider } from '../src/context/LanguageContext';
import { CookieProvider } from '../src/context/CookieContext';

vi.mock('../src/components/common/Newsletter', () => ({
  default: () => <form aria-label="newsletter" />,
}));

function renderFooter(language = 'en') {
  localStorage.setItem('lha-language', language);
  return render(
    <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <LanguageProvider>
        <CookieProvider>
          <Footer />
        </CookieProvider>
      </LanguageProvider>
    </MemoryRouter>,
  );
}

const expected = {
  instagram: {
    label: 'Follow Libya Hoops Academy on Instagram',
    href: 'https://www.instagram.com/libyahoopsacademy',
  },
  facebook: {
    label: 'Follow Libya Hoops Academy on Facebook',
    href: 'https://www.facebook.com/share/19EM6Pz1n3/?mibextid=wwXIfr',
  },
  tiktok: {
    label: 'Follow Libya Hoops Academy on TikTok',
    href: 'https://www.tiktok.com/@libyahoopsacademy?_r=1&_t=ZS-987u4toLwAR',
  },
  email: {
    label: 'Open the Libya Hoops Academy contact form',
    href: '/contact#contact-form',
  },
};

describe('Footer contact icons', () => {
  it('renders exactly one accessible link for each exact destination', () => {
    renderFooter();
    const footer = screen.getByRole('contentinfo');
    for (const [id, item] of Object.entries(expected)) {
      const links = within(footer).getAllByRole('link', { name: item.label });
      expect(links).toHaveLength(1);
      expect(links[0]).toHaveAttribute('href', item.href);
      expect(links[0].querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
      if (id === 'email') {
        expect(links[0]).not.toHaveAttribute('target');
        expect(links[0]).not.toHaveAttribute('rel');
      } else {
        expect(links[0]).toHaveAttribute('target', '_blank');
        expect(links[0]).toHaveAttribute('rel', 'noopener noreferrer');
      }
    }
  });

  it('contains the exact English and Arabic translated labels', () => {
    const translations = readFileSync('src/data/translations.js', 'utf8');
    expect(translations).toContain('Follow Libya Hoops Academy on Instagram');
    expect(translations).toContain('Follow Libya Hoops Academy on Facebook');
    expect(translations).toContain('Follow Libya Hoops Academy on TikTok');
    expect(translations).toContain('Open the Libya Hoops Academy contact form');
    expect(translations).toContain('تابع أكاديمية ليبيا هوبس على إنستغرام');
    expect(translations).toContain('تابع أكاديمية ليبيا هوبس على فيسبوك');
    expect(translations).toContain('تابع أكاديمية ليبيا هوبس على تيك توك');
    expect(translations).toContain('فتح نموذج التواصل مع أكاديمية ليبيا هوبس');
  });

  it('has one social row, one brand lockup, no placeholders, and retains the brand assets without advertising inactive providers', () => {
    renderFooter();
    const footer = screen.getByRole('contentinfo');
    expect(within(footer).getAllByRole('group', { name: 'Social and contact links' })).toHaveLength(
      1,
    );
    expect(
      within(footer).getAllByRole('link', { name: 'Libya Hoops Academy', exact: true }),
    ).toHaveLength(1);
    expect(footer.querySelector('a[href="#"]')).toBeNull();
    for (const [key, name] of [
      ['visa', 'Visa'],
      ['mastercard', 'Mastercard'],
      ['apple-pay', 'Apple Pay'],
      ['google-pay', 'Google Pay'],
      ['samsung-pay', 'Samsung Pay'],
    ]) {
      expect(readFileSync(`public/images/payments/${key}.png`).length).toBeGreaterThan(0);
      expect(within(footer).queryByRole('img', { name, exact: true })).toBeNull();
    }
    for (const name of ['Shop', 'Academy', 'Help', 'Legal']) {
      expect(within(footer).getByRole('navigation', { name, exact: true })).toBeInTheDocument();
    }
  });
});

it.each([
  ['en', 'Available payment methods are shown at checkout.'],
  ['ar', 'تظهر طرق الدفع المتاحة عند إتمام الطلب.'],
])('shows only accurate payment guidance in %s', (locale, notice) => {
  renderFooter(locale);
  const footer = screen.getByRole('contentinfo');
  expect(within(footer).getByText(notice)).toBeVisible();
  expect(footer.querySelector('img[src*="/payments/"]')).toBeNull();
  expect(footer.querySelector('a[href*="payment"]')).toBeNull();
  expect(footer.querySelectorAll('a[href="/contact"]')).toHaveLength(1);
});

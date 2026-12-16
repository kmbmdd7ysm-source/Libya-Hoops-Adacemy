import { trackEvent } from './analytics';
import { getTraining } from '../data/onlineTraining';

// Share the public route and validated catalog choices only.
/**
 * @param {string} origin
 * @param {{pathname: string, search?: string}} location
 * @param {{color?: string, size?: string}} [choice]
 */
export function publicShareUrl(origin, location, { color, size } = {}) {
  const url = new URL(origin);
  url.search = '';
  url.hash = '';
  url.pathname = location.pathname;
  const training = /^\/online-training\/([^/]+)\/?$/.exec(location.pathname);
  if (training) {
    const plans = new URLSearchParams(location.search).getAll('plan');
    const program = getTraining(training[1]);
    if (
      plans.length === 1 &&
      program &&
      'purchaseOptions' in program &&
      program.purchaseOptions.some((option) => option.id === plans[0])
    ) {
      url.searchParams.set('plan', plans[0]);
    }
    return url.href;
  }
  if (color) url.searchParams.set('color', color);
  if (size) url.searchParams.set('size', size);
  return url.href;
}

export async function share({ title, text, url, method }) {
  trackEvent('share', { method, title });
  if (method === 'native' && navigator.share) {
    await navigator.share({ title, text, url });
    return true;
  }
  if (method === 'copy') {
    await navigator.clipboard.writeText(url);
    return true;
  }
  if (method === 'whatsapp')
    window.open(
      `https://wa.me/?text=${encodeURIComponent(`${title}\n${url}`)}`,
      '_blank',
      'noopener,noreferrer',
    );
  if (method === 'facebook')
    window.open(
      `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`,
      '_blank',
      'noopener,noreferrer',
    );
  if (method === 'x')
    window.open(
      `https://twitter.com/intent/tweet?text=${encodeURIComponent(title)}&url=${encodeURIComponent(url)}`,
      '_blank',
      'noopener,noreferrer',
    );
  if (method === 'email')
    window.location.href = `mailto:?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(`${text}\n${url}`)}`;
  return true;
}

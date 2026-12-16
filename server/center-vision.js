// The default central service is the live Academy. Preview credentials,
// customer requests and writes must never fall back to that service.
const live = 'https://br-sweet-mountain-b46pgqvs-centerapi.compute.c-6.us-east-2.aws.neon.tech/api';
function endpoint(value) {
  const address = new URL(value.trim());
  if (
    address.protocol !== 'https:' ||
    address.username ||
    address.password ||
    address.search ||
    address.hash ||
    address.hostname.endsWith('.')
  )
    throw new Error('invalid_center_vision_origin');
  return address.origin + address.pathname.replace(/\/+$/, '');
}

export function centerVisionBase(publicCatalog = false) {
  const {
    VERCEL_ENV: env,
    CENTER_VISION_API_BASE_URL: configured,
    CENTER_VISION_PREVIEW_API_BASE_URL: preview,
  } = process.env;
  const production = endpoint(configured ?? live);
  if (env === undefined || env === 'production') return production;
  // Only the fixed anonymous catalog readers can opt in to the public data.
  if (preview === undefined && publicCatalog) return production;
  if (!preview) throw new Error('missing_preview_api');
  const target = endpoint(preview);
  const host = new URL(target).hostname;
  if ([live, production].some((base) => new URL(base).hostname === host))
    throw new Error('preview_requires_isolated_api');
  return target;
}

import {
  additionalPeriods,
  managedFields,
  publicTrainingListing,
} from '../src/utils/managedOptions.js';
import { centerVisionBase } from '../server/center-vision.js';
import { sharePublicRead, indicateBusy } from '../server/public-read.js';
import { validTrainingPeriods } from '../src/utils/trainingLine.js';
import { commerceConfig, deliveryPolicy } from '../src/config/commerce.js';

const publicPeriods = new Set([
  ...additionalPeriods,
  'standard',
  'monthly',
  'annual',
  'one-month',
  'three-months',
  'six-months',
]);
const validPrice = (value) => Number.isFinite(value) && value >= 0;

function publishedFields({ publicId, publication, tiers, price, listing }) {
  if (!/^LHA-ONLINE-OT9\d{12}$/.test(publicId)) {
    const approved = publicTrainingListing(publicId, listing);
    return approved ? { listing: approved } : {};
  }
  const { nameAr, nameEn, eligibility, durationDays, revision } = publication ?? {};
  const text = (value, limit) =>
    typeof value === 'string' && value.trim() && value.length <= limit && !/[<>\0]/.test(value);
  if (
    !text(nameAr, 160) ||
    !/\p{Script=Arabic}/u.test(nameAr) ||
    !text(nameEn, 160) ||
    !/[a-z]/i.test(nameEn) ||
    !text(eligibility, 240) ||
    !Number.isInteger(durationDays) ||
    durationDays < 1 ||
    durationDays > 3650 ||
    !Number.isSafeInteger(revision) ||
    revision < 1
  )
    throw new Error('invalid_training_publication');
  // Staff references, course materials and entitlement details are private.
  const extra = managedFields(publication, tiers);
  if (!extra || tiers.standard !== price || price <= 0)
    throw new Error('invalid_training_publication');
  return { publication: { nameAr, nameEn, eligibility, durationDays, revision, ...extra } };
}

function publicTrainingOffers(data) {
  if (!Array.isArray(data?.offers)) throw new Error('invalid_training_catalog');
  const seen = new Set();
  return data.offers.map((offer) => {
    if (
      typeof offer?.publicId !== 'string' ||
      !/^LHA-ONLINE-OT\d+$/.test(offer.publicId) ||
      seen.has(offer.publicId) ||
      offer.currency !== 'USD' ||
      !validPrice(offer.price) ||
      !offer.tiers ||
      typeof offer.tiers !== 'object' ||
      Array.isArray(offer.tiers)
    ) {
      throw new Error('invalid_training_offer');
    }
    seen.add(offer.publicId);
    const periods = Object.entries(offer.tiers).filter(([name]) => publicPeriods.has(name));
    if (!periods.length || periods.some(([, price]) => !validPrice(price))) {
      throw new Error('invalid_training_periods');
    }
    const tiers = Object.fromEntries(periods);
    const { availablePeriods } = offer;
    if (!validTrainingPeriods(availablePeriods, tiers)) throw new Error('invalid_training_window');
    return {
      ...publishedFields(offer),
      publicId: offer.publicId,
      currency: offer.currency,
      price: offer.price,
      tiers,
      ...(availablePeriods ? { availablePeriods } : {}),
    };
  });
}

const readOffers = sharePublicRead(
  () =>
    fetch(centerVisionBase(true) + '/v1/public/lha/training-offers', {
      credentials: 'omit',
      redirect: 'error',
      cache: 'no-store',
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(7000),
    }),
  async (response) => {
    return publicTrainingOffers(await response.json());
  },
);
const readSettings = sharePublicRead(
  () =>
    fetch(`${centerVisionBase(true)}/v1/public/store/lha/commerce-settings`, {
      credentials: 'omit',
      headers: { Accept: 'application/json' },
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(6000),
    }),
  async (upstream) => {
    const settings = await upstream.json();
    if (
      settings?.currency !== commerceConfig.baseCurrency ||
      (settings.contractVersion !== undefined &&
        settings.contractVersion !== deliveryPolicy.contractVersion) ||
      settings.shippingCountry !== deliveryPolicy.shippingCountry ||
      typeof settings.usdToLydRate !== 'number' ||
      !Number.isFinite(settings.usdToLydRate) ||
      settings.usdToLydRate <= 0 ||
      settings.shippingLyd !== deliveryPolicy.shippingLyd ||
      settings.freeShippingThresholdUsd !== deliveryPolicy.freeShippingThresholdUsd
    )
      throw new Error('settings_invalid');

    const codes = Array.isArray(settings.paymentMethods) ? settings.paymentMethods : [];
    return {
      usdToLydRate: settings.usdToLydRate,
      trainingCash:
        codes.includes('cash_on_delivery') &&
        Array.isArray(settings.trainingCashCountries) &&
        settings.trainingCashCountries.includes('LY'),
      methods: [
        ...new Set(
          codes.filter((code) =>
            code === 'digital_wallet'
              ? (process.env.CENTER_VISION_WALLET_ORIGINS || '').split(',').some((raw) => {
                  const url = raw.trim();
                  return (
                    URL.canParse(url) && new URL(url).origin === url && url.startsWith('https://')
                  );
                })
              : ['cash_on_delivery', 'bank_transfer', 'libyan_card', 'international_card'].includes(
                  code,
                ),
          ),
        ),
      ],
    };
  },
);

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ ok: false, error: 'method_not_allowed' });
  }
  try {
    if (req.query?.view === 'training-offers') {
      const offers = await readOffers();
      return res.status(200).json({ offers });
    }
    const settings = await readSettings();
    if (req.query?.view === 'payment-methods') {
      return res.status(200).json({
        methods: settings.methods,
        ...(settings.trainingCash ? { trainingCashCountries: ['LY'] } : {}),
      });
    }
    return res.status(200).json({ ok: true, usdToLydRate: settings.usdToLydRate });
  } catch (error) {
    indicateBusy(res, error);
    return res.status(503).json({ ok: false, error: 'commerce_settings_unavailable' });
  }
}

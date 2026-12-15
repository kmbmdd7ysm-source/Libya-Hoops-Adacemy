import { sharePublicRead, indicateBusy } from '../server/public-read.js';
import { validTrainingPeriods } from '../src/utils/trainingLine.js';
import { commerceConfig, deliveryPolicy } from '../src/config/commerce.js';
const CENTER_VISION_API = (
  process.env.CENTER_VISION_API_BASE_URL ||
  'https://br-sweet-mountain-b46pgqvs-centerapi.compute.c-6.us-east-2.aws.neon.tech/api'
).replace(/\/$/, '');

const publicPeriods = new Set([
  'standard',
  'monthly',
  'annual',
  'one-month',
  'three-months',
  'six-months',
]);
const validPrice = (value) => Number.isFinite(value) && value >= 0;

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
    fetch(CENTER_VISION_API + '/v1/public/lha/training-offers', {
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
    fetch(`${CENTER_VISION_API}/v1/public/store/lha/commerce-settings`, {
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
              : ['cash_on_delivery', 'libyan_card', 'international_card'].includes(code),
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

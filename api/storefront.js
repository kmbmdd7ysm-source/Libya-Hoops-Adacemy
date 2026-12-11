import { canonicalVariantSku } from '../src/utils/variantSku.js';
import { SESSION, readCookie } from '../server/customer-cookie.js';
import { storefrontEvents } from '../src/services/storefrontEvents.js';
import { inquiryEmail } from '../server/inquiry-email.js';
const base=(process.env.CENTER_VISION_API_BASE_URL || 'https://br-sweet-mountain-b46pgqvs-centerapi.compute.c-6.us-east-2.aws.neon.tech/api').replace(/\/$/,'');
export default async function handler(req,res) {
  res.setHeader('Cache-Control','no-store');
  if(req.method!=='POST')return res.status(405).json({ok:false});
  if(req.headers.origin!=='https://' + req.headers.host || !/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || ''))return res.status(403).json({ok:false});
  const action=req.query?.action;
  const body = req.body;
  if (!body || typeof body !== 'object' || Array.isArray(body)) return res.status(400).json({ok:false});
  if (Buffer.byteLength(JSON.stringify(body)) > 32000) return res.status(413).json({ok:false});
  let path,payload;
  if(action==='activity' && storefrontEvents.has(body.event)) {
    path='/v1/public/lha/activity';payload={event:body.event};
  } else if (action === 'newsletter' && body.consent === true) {
    const email = inquiryEmail(body.email);
    if (!email) return res.status(400).json({ok:false});
    path='/v1/public/lha/newsletter';
    payload={email,consent:true,locale:body.locale === 'ar'?'ar':'en'};
  } else if (action === 'newsletter-action' && typeof body.id === 'string' && /^INQ-\d{7,}$/.test(body.id)
      && ['confirm','cancel'].includes(body.action) && typeof body.token === 'string' && /^[A-Za-z0-9_-]{43}$/.test(body.token)) {
    path='/v1/public/lha/newsletter/action';
    payload={id:body.id,action:body.action,token:body.token};
  } else if (action === 'payment') {
    // Only payment instruments hosted by the merchant's processor may collect card details.
    // Center Vision receives product identifiers and contact details for central validation.
    if (!Array.isArray(body.items) || !body.items.length || body.items.length > 25 ||
        body.items.some(item => !item || typeof item !== 'object' || Array.isArray(item))) return res.status(400).json({ok:false});
    path='/v1/public/store/lha/payment-session';
    payload={idempotencyKey:body.idempotencyKey, email:body.customer?.email, items:body.items.map(item=>({
      id:item.id,sku:typeof item.sku === 'string' ? canonicalVariantSku(item.sku) : undefined,quantity:item.quantity,purchaseOption:item.purchaseOption?.id || item.purchaseOption,
    }))};
  } else if(action==='event' && /^(?:LHA-EV-\d{6,8}|LHA-EVENT-EV\d{2,6})$/.test(body.id) && typeof body.email==='string' && typeof body.fullName==='string') {
    path='/v1/public/lha/events/'+body.id+'/register';
    payload={fullName:body.fullName,email:body.email,phone:body.phone,notes:body.notes};
  } else return res.status(400).json({ok:false});
  try {
    const upstream=await fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json',...((action==='payment' || action==='event') && readCookie(req,SESSION) ? {authorization:'Bearer '+readCookie(req,SESSION)} : {})},body:JSON.stringify(payload),redirect:'error',signal:AbortSignal.timeout(12000)});
    if(!upstream.ok)return res.status(upstream.status>=500 ? 503 : upstream.status).json({ok:false});
    const result=await upstream.json();
    if(action==='activity' && result.recorded===true)return res.status(204).end();
    if (action === 'newsletter' && result.accepted === true && typeof result.publicId === 'string' && /^INQ-\d{7,}$/.test(result.publicId)) return res.status(200).json({ ok:true });
    if (action === 'newsletter-action' && result.state === (body.action === 'confirm' ? 'ACTIVE' : 'WITHDRAWN')) return res.status(200).json({ ok:true,state:result.state });
    if (action === 'payment') {
      const checkout = new URL(result.checkoutUrl);
      const merchantOrigins = (process.env.CENTER_VISION_CHECKOUT_ORIGINS || '').split(',').map(value => value.trim());
      if (checkout.protocol !== 'https:' || checkout.username || checkout.password || !merchantOrigins.includes(checkout.origin)) {
        return res.status(502).json({ ok: false });
      }
      return res.status(200).json({ ok: true, url: checkout.href });
    }
    if (action === 'event' && typeof result.registrationPublicId === 'string' &&
        /^LHA-EVR-\d{7,}$/.test(result.registrationPublicId) && ['PENDING','CONFIRMED','WAITLISTED'].includes(result.status)) {
      const { registrationPublicId, status, price, currencyCode, orderPublicId } = result;
      return res.status(200).json({ ok:true, registrationPublicId, status, price, currencyCode, orderPublicId });
    }
    return res.status(502).json({ok:false});
  } catch {return res.status(503).json({ok:false});}
}

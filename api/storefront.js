import { storefrontEvents } from '../src/services/storefrontEvents.js';
const base=(process.env.CENTER_VISION_API_BASE_URL || 'https://br-sweet-mountain-b46pgqvs-centerapi.compute.c-6.us-east-2.aws.neon.tech/api').replace(/\/$/,'');
export default async function handler(req,res) {
  res.setHeader('Cache-Control','no-store');
  if(req.method!=='POST')return res.status(405).json({ok:false});
  if(req.headers.origin!=='https://' + req.headers.host || !/^application\/json\b/i.test(req.headers['content-type'] || ''))return res.status(403).json({ok:false});
  const action=req.query?.action;
  const body=req.body || {};
  let path,payload;
  if(action==='activity' && storefrontEvents.has(body.event)) {
    path='/v1/public/lha/activity';payload={event:body.event};
  } else if(action==='event' && /^LHA-EV-\d{6,8}$/.test(body.id) && typeof body.email==='string' && typeof body.fullName==='string') {
    path='/v1/public/lha/events/'+body.id+'/register';
    payload={fullName:body.fullName,email:body.email,phone:body.phone,notes:body.notes};
  } else return res.status(400).json({ok:false});
  try {
    const upstream=await fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),redirect:'error',signal:AbortSignal.timeout(12000)});
    if(!upstream.ok)return res.status(upstream.status>=500 ? 503 : upstream.status).json({ok:false});
    const result=await upstream.json();
    if(action==='activity' && result.recorded===true)return res.status(204).end();
    if(action==='event' && result.registrationPublicId && ['PENDING','CONFIRMED','WAITLISTED'].includes(result.status))return res.status(200).json({ok:true,...result});
    return res.status(502).json({ok:false});
  } catch {return res.status(503).json({ok:false});}
}

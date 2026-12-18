import http from 'node:http';
import {randomUUID,timingSafeEqual} from 'node:crypto';
const base='https://api-m.sandbox.paypal.com';
const guard=process.env.TIMEAX_PROBE_GUARD??'';
const host=process.env.RENDER_EXTERNAL_HOSTNAME??'';
if(!/^[a-f0-9]{64}$/.test(guard)||!/^[a-z0-9-]+\.onrender\.com$/.test(host))throw Error('Isolated probe configuration missing');
const origin='https://'+host;
const gate=Buffer.from(guard);
const valid=(s)=>typeof s==='string'&&/^[A-Za-z0-9_-]{12,200}$/.test(s);
let used=false;
const server=http.createServer(async(req,res)=>{
 res.setHeader('Cache-Control','no-store');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Content-Type-Options','nosniff');
 res.setHeader('Content-Security-Policy',"default-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");
 const send=(status,html)=>{res.writeHead(status,{'Content-Type':'text/html; charset=utf-8'});res.end('<!doctype html><meta charset="utf-8"><title>Timeax Sandbox</title>'+html)};
 if(req.method==='GET'&&req.url==='/health')return send(200,'ok');
 if(req.url!=='/probe')return send(404,'Not found');
 if(used)return send(410,'Sandbox probe closed');
 if(req.method==='GET')return send(200,'<h1>Timeax Sandbox</h1><p>Temporary private check. Sandbox credentials only.</p><form method="post" autocomplete="off"><p><label>Probe access <input name="access" type="password" maxlength="64" required></label></p><p><label>Sandbox Client ID <input name="client" type="password" maxlength="200" required></label></p><p><label>Sandbox API Secret <input name="secret" type="password" maxlength="200" required></label></p><button>Create Sandbox order</button></form>');
 if(req.method!=='POST'||req.headers.origin!==origin||!req.headers['content-type']?.startsWith('application/x-www-form-urlencoded'))return send(403,'Denied');
 const b=[];let size=0;
 try{
  for await(const x of req){size+=x.length;if(size>4096)throw Error();b.push(x);}
  const form=new URLSearchParams(Buffer.concat(b).toString()),g=Buffer.from(form.get('access')??'');
  if(g.length!==gate.length||!timingSafeEqual(g,gate))return send(403,'Denied');
  const client=form.get('client'),secret=form.get('secret');
  if(!valid(client)||!valid(secret))return send(400,'Invalid Sandbox keys format');
  if(used)return send(410,'Sandbox probe closed');
  used=true;
  const auth=await fetch(base+'/v1/oauth2/token',{method:'POST',redirect:'error',headers:{Authorization:'Basic '+Buffer.from(client+':'+secret).toString('base64'),'Content-Type':'application/x-www-form-urlencoded'},body:'grant_type=client_credentials',signal:AbortSignal.timeout(12000)});
  if(!auth.ok){console.log('sandbox oauth HTTP',auth.status);return send(502,'Sandbox authentication failed');}
  const a=await auth.json();if(typeof a.access_token!=='string')throw Error();
  const r=await fetch(base+'/v2/checkout/orders',{method:'POST',redirect:'error',headers:{Authorization:'Bearer '+a.access_token,'Content-Type':'application/json','PayPal-Request-Id':randomUUID(),Prefer:'return=representation'},body:JSON.stringify({intent:'CAPTURE',purchase_units:[{reference_id:'timeax-sandbox-probe',amount:{currency_code:'PLN',value:'114.40'}}]}),signal:AbortSignal.timeout(12000)});
  if(!r.ok){console.log('sandbox orders HTTP',r.status); return send(502,'Sandbox order request failed');}
  const o=await r.json(), unit=o.purchase_units?.[0], candidate=(o.links??[]).find(x=>['approve','payer-action'].includes(x.rel));
  const link=new URL(candidate?.href??'https://invalid.invalid');
  if(!['CREATED','PAYER_ACTION_REQUIRED'].includes(o.status)||link.origin!=='https://www.sandbox.paypal.com'||!/^[A-Z0-9]{8,32}$/.test(o.id??'')||unit?.amount?.value!=='114.40'||unit?.amount?.currency_code!=='PLN')throw Error();
  console.log('Sandbox order created',o.status,unit.amount.currency_code,unit.amount.value);
  const escape=str=>str.replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;');
  return send(200,'<h1>Sandbox order created</h1><p>114.40 PLN, awaiting test-buyer approval. No real money.</p><a rel="noreferrer" href="'+escape(link.href)+'">Open PayPal Sandbox approval</a>');
 }catch{console.log('Sandbox check failed without logging sensitive details');send(502,'Sandbox check failed');}
 finally{for(const x of b)x.fill(0);}
});
server.listen(Number(process.env.PORT??10000),'0.0.0.0');

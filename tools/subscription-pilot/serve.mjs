import {readFileSync,existsSync} from 'node:fs';
import {createServer} from 'node:http';
import {randomUUID} from 'node:crypto';
import {makePilot} from './model.mjs';
import {sandboxPayPal} from './paypal.mjs';
const sandbox = process.argv.includes('--paypal'), admin=process.argv.includes('--admin');
if(sandbox&&admin)throw Error('Admin time simulation is not available in PayPal Sandbox mode');
const portArg=process.argv.find(v=>v.startsWith('--port='));
const chosenPort=portArg?Number(portArg.slice(7)):5186;
if(!Number.isInteger(chosenPort)||chosenPort<1024||chosenPort>65535)throw Error('Invalid local port');
if(sandbox&&existsSync('.timeax-paypal-sandbox.local'))process.loadEnvFile('.timeax-paypal-sandbox.local');
const paypal=sandbox?sandboxPayPal({client:process.env.TIMEAX_PAYPAL_SANDBOX_CLIENT_ID,secret:process.env.TIMEAX_PAYPAL_SANDBOX_CLIENT_SECRET}):undefined;
const host='127.0.0.1', port=chosenPort, origin='http://'+host+':'+port;
const sessions=new Map(), headers={'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff',
 'Content-Security-Policy':"default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'"};
const assets=new Map([['/',['index.html','text/html']],['/ui.js',['ui.js','text/javascript']]].map(([path,[file,type]])=>[path,{type,body:readFileSync(new URL(file,import.meta.url))}]));
createServer(async(req,res)=>{
 function reply(code,body,type='application/json'){res.writeHead(code,{...headers,'Content-Type':type+'; charset=utf-8'});res.end(type==='application/json'?JSON.stringify(body):body);}
 if(req.headers.host!==host+':'+port)return reply(403,{error:'bad-host'});
 const url=new URL(req.url,origin);
 const key=/(?:^|; )timeax_billing_pilot=([0-9a-f-]{36})(?:;|$)/.exec(req.headers.cookie??'')?.[1];
 const session=sessions.get(key);
 let pilot=session?.pilot;
 if(req.method==='GET'&&assets.has(url.pathname)){
  if(url.pathname==='/'&&!pilot){
   if(sessions.size>=500)return reply(503,{error:'pilot-session-limit'});
   const id=randomUUID(), fixture={offset:0};
   fixture.pilot=makePilot({paypal,origin,now:()=>new Date(Date.now()+fixture.offset*86400000)});sessions.set(id,fixture);
   res.setHeader('Set-Cookie','timeax_billing_pilot='+id+'; HttpOnly; SameSite=Lax; Path=/');
  }
  const asset=assets.get(url.pathname);return reply(200,asset.body,asset.type);
 }
 if(!pilot)return reply(403,{error:'pilot-session-required'});
 if(req.method==='GET'&&['/api/workspace','/api/archive','/api/archive.csv'].includes(url.pathname)){
  try{
   const role=url.searchParams.get('role');
   if(url.pathname==='/api/workspace'){
    const data=pilot.workspace(role);
    return data?reply(200,data):reply(403,{error:'archive-only'});
   }
   const reports=pilot.archive(role);
   if(url.pathname==='/api/archive')return reply(200,{reports});
   res.setHeader('Content-Disposition','attachment; filename="timeax-demo-archive.csv"');
   return reply(200,'date,hours\r\n'+reports.map(r=>r.start+','+r.hours).join('\r\n')+'\r\n','text/csv');
  }catch{return reply(400,{error:'unknown-payer'});}
 }
 if(url.pathname==='/api/context'&&req.method==='GET'){
  try{return reply(200,{...pilot.state(url.searchParams.get('role')),demoAdmin:admin,offset:session.offset});}catch{return reply(400,{error:'unknown-payer'});}
 }
 if(!['/api/quote','/api/create','/api/cancel','/api/complete','/api/gift-quote','/api/gift','/api/time'].includes(url.pathname)||url.search||req.method!=='POST')return reply(404,{error:'not-found'});
 if(req.headers.origin!==origin||req.headers['content-type']!=='application/json')return reply(403,{error:'bad-origin'});
 try{
  let chunks='',size=0;
  for await(const part of req){size+=part.length;if(size>4096)return reply(413,{error:'request-too-large'});chunks+=part;}
  const b=JSON.parse(chunks);
  if(['/api/gift-quote','/api/gift','/api/time'].includes(url.pathname)&&!admin)return reply(403,{error:'demo-admin-off'});
  const a={'/api/quote':()=>pilot.quote(b.role,b.plan),'/api/create':()=>pilot.create(b.role,b.quote),
   '/api/cancel':()=>pilot.cancel(b.role,b.id),'/api/complete':()=>pilot.complete(b.role,b.id,b.token),
   '/api/gift-quote':()=>pilot.quoteGift(b.role,b.duration),'/api/gift':()=>pilot.grantGift(b.role,b.quote,b.key),
   '/api/time':()=>{if(![1,3,7,30].includes(b.days)||session.offset+b.days>365)throw Error('gift-invalid-day');pilot.state(b.role);session.offset+=b.days;return null;}};
  const result=await a[url.pathname]();
  return reply(200,result?.mode?{...result,demoAdmin:admin,offset:session.offset}:result);
 }catch(e){const code=e?.message??'';return reply(409,{error:/^(sandbox-|plan-|period-|trial-|gift-|checkout-|quote-|cannot-)/.test(code)?code:'pilot-request-failed'});}
}).listen(port,host,()=>console.log(origin+' '+(paypal?'PayPal sandbox only':admin?'simulation / demo admin':'simulation only')));

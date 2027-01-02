import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createAccountantLinkHandler,ACCOUNTANT_LINK_ISSUER,ACCOUNTANT_LINK_LEGACY_UNTIL} from '../lib/accountant-links.server.mjs';
import {createHmac} from 'node:crypto';
import {ISSUER} from '../lib/provider-adapters.mjs';
const id=n=>'11111111-1111-4111-8111-'+String(n).padStart(12,'0');
const org=id(1), other=id(2), member=id(3), card=id(4), draft=id(5), op=id(6);
const base='https://timeax.pl';
let clock=Date.parse('2026-12-12T23:00:00Z');
const now=()=>clock;
function fixture(){
 let revoked=false, calls=0, rota=[]; const audits=[];
 const team={async invoke(s,action,b){
  if(s.issuer===ISSUER){
   if(b.organizationId!==org||b.id!==card||revoked&&action!=='accountant-links-revoke')throw Object.assign(Error(),{code:'42501'});
   if(action==='accountant-links-copy')return {id:card};
   if(action==='accountant-links-revoke'){revoked=true;return {id:card,revoked};}
   throw Error('unexpected company action');
  }
  assert.equal(s.issuer,ACCOUNTANT_LINK_ISSUER);
  if(s.subject!==card||revoked||b.organizationId&&b.organizationId!==org)throw Object.assign(Error(),{code:'42501'});
  return {id:card,organizationId:org,memberId:member,name:'Sample accountant',companyName:'Sample company'};
 }};
 const pay={async invoke(a,action,b){
  calls++;rota.push({a,action,b});assert.equal(a.issuer,ACCOUNTANT_LINK_ISSUER);assert.equal(a.subject,card);assert.equal(b.organizationId,org);
  return action==='context'?{organizationId:org,membershipId:member,role:'accountant',drafts:[]}: {saved:true};
 }};
 const resolve=async req=>req.headers.get('cookie')==='owner=fixture'?{issuer:ISSUER,state:'verified',isAnonymous:false,emailConfirmed:true,expiresAt:now()+120000,isActive:async()=>true}:{state:'anonymous'};
 const handle=createAccountantLinkHandler({origin:base,team,payroll:pay,key:'w'.repeat(43),resolveSession:resolve,now,audit:e=>audits.push(e)});
 return {calls:()=>calls,rota,handle,audits};
}
const path='/api/accountant-link';
const company='/api/company-accountants/'+org+'/';
const req=(path,body,cookie,origin=base)=>new Request(base+path,{method:body===undefined?'GET':'POST',headers:{origin,...(cookie?{cookie}:{}),...(body===undefined?{}:{'content-type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body)});
test('same revocable link on recopy; copied link gives only tenant-scoped payroll',async()=>{
 const {handle,rota,audits}=fixture();
 const copy=async()=>(await (await handle(req(company+'copy',{id:card},'owner=fixture'))).json()).link;
 const token=await copy();
 assert.equal(token,await copy());
 assert.match(token,/^[-a-f0-9]{36}\.\d{10}\.[a-f0-9]{64}$/);
 assert.equal((await handle(req(path+'/exchange',{token},undefined,'https://foreign.example'))).status,403);
 assert.equal((await handle(req(path+'/exchange',{token:token.slice(0,-1)+(token.at(-1)==='0'?'1':'0')}))).status,403);
 const open=await handle(req(path+'/exchange',{token}));
 assert.equal(open.status,200);
 const header=open.headers.get('set-cookie');
 assert.match(header,/HttpOnly; Secure; SameSite=Strict$/);
 assert.ok(!header.includes(token));
 const cookie=header.split(';')[0];
 assert.equal((await handle(req(path+'/payslips/'+card+'/'+other+'/context',undefined,cookie))).status,403);
 assert.equal((await handle(req(path+'/payslips/'+card+'/'+org+'/context',undefined,cookie))).status,200);
 assert.equal((await handle(req(path+'/payslips/'+card+'/'+org+'/rate',{id:draft},cookie))).status,404);
 assert.equal((await handle(req(path+'/payslips/'+card+'/'+org+'/issue',{operationId:op,id:draft,revision:1,confirmed:true},cookie))).status,200);
 assert.deepEqual(rota.map(r=>r.action),['context','issue']);
 // Issuance through the link is audited with ids only, no names or amounts.
 assert.equal(audits.length,1);
 assert.equal(audits[0].event,'accountant-payslip-issued');
 assert.equal(audits[0].linkId,card);
 assert.equal(audits[0].organizationId,org);
 assert.equal(audits[0].memberId,member);
 assert.equal(audits[0].payslipId,draft);
 assert.ok(!JSON.stringify(audits[0]).includes('Sample'));
 assert.equal((await handle(req(company+'revoke',{id:card},cookie))).status,401);
 assert.equal((await handle(req(company+'revoke',{id:card},'owner=fixture'))).status,200);
 assert.equal((await handle(req(path+'/exchange',{token}))).status,403);
 assert.equal((await handle(req(path+'/session',undefined,cookie))).status,403);
 assert.equal((await handle(req(path+'/payslips/'+card+'/'+org+'/context',undefined,cookie))).status,403);
});

const legacyToken=card+'.'+createHmac('sha256',Buffer.from('w'.repeat(43),'base64url'))
 .update('timeax/accountant/v1/link/'+card).digest('hex');
test('copied link expires after 30 days with a clear error; recopy mints a fresh one',async()=>{
 clock=Date.parse('2027-01-02T00:00:00Z');
 const {handle}=fixture();
 const copy=async()=>(await (await handle(req(company+'copy',{id:card},'owner=fixture'))).json());
 const first=await copy();
 assert.equal(first.expiresAt,'2027-02-01T00:00:00.000Z');
 clock+=29*24*3600*1000;
 assert.equal((await handle(req(path+'/exchange',{token:first.link}))).status,200);
 clock+=2*24*3600*1000;
 const expired=await handle(req(path+'/exchange',{token:first.link}));
 assert.equal(expired.status,403);
 assert.equal((await expired.json()).error,'link-expired');
 // A tampered expiry is denied, not reported as expired.
 const tampered=first.link.replace(/\.\d{10}\./,'.1999999999.');
 const denied=await handle(req(path+'/exchange',{token:tampered}));
 assert.equal(denied.status,403);
 assert.equal((await denied.json()).error,'denied');
 const fresh=await copy();
 assert.notEqual(fresh.link,first.link);
 assert.equal((await handle(req(path+'/exchange',{token:fresh.link}))).status,200);
});
test('legacy links without expiry work until the fixed cutoff, then expire clearly',async()=>{
 const {handle}=fixture();
 clock=ACCOUNTANT_LINK_LEGACY_UNTIL-1000;
 const open=await handle(req(path+'/exchange',{token:legacyToken}));
 assert.equal(open.status,200);
 // The session cookie is capped at the legacy deadline, not a full 8h.
 assert.match(open.headers.get('set-cookie'),/Max-Age=1;/);
 clock=ACCOUNTANT_LINK_LEGACY_UNTIL;
 const expired=await handle(req(path+'/exchange',{token:legacyToken}));
 assert.equal(expired.status,403);
 assert.equal((await expired.json()).error,'link-expired');
});
test('exchange is rate limited per link with Retry-After',async()=>{
 clock=Date.parse('2027-01-02T00:00:00Z');
 const {handle}=fixture();
 let last;
 for(let i=0;i<25;i++)last=await handle(req(path+'/exchange',{token:legacyToken}));
 assert.equal(last.status,429);
 assert.equal((await last.json()).error,'rate-limited');
 assert.ok(Number(last.headers.get('retry-after'))>=1);
});

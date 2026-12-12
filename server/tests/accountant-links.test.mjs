import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createAccountantLinkHandler,ACCOUNTANT_LINK_ISSUER} from '../lib/accountant-links.server.mjs';
import {ISSUER} from '../lib/provider-adapters.mjs';
const id=n=>'11111111-1111-4111-8111-'+String(n).padStart(12,'0');
const org=id(1), other=id(2), member=id(3), card=id(4), draft=id(5), op=id(6);
const base='https://timeax.pl';
const now=()=>Date.parse('2026-12-12T23:00:00Z');
function fixture(){
 let revoked=false, calls=0, rota=[];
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
 const handle=createAccountantLinkHandler({origin:base,team,payroll:pay,key:'w'.repeat(43),resolveSession:resolve,now});
 return {calls:()=>calls,rota,handle};
}
const path='/api/accountant-link';
const company='/api/company-accountants/'+org+'/';
const req=(path,body,cookie,origin=base)=>new Request(base+path,{method:body===undefined?'GET':'POST',headers:{origin,...(cookie?{cookie}:{}),...(body===undefined?{}:{'content-type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body)});
test('same revocable link on recopy; copied link gives only tenant-scoped payroll',async()=>{
 const {handle,rota}=fixture();
 const copy=async()=>(await (await handle(req(company+'copy',{id:card},'owner=fixture'))).json()).link;
 const token=await copy();
 assert.equal(token,await copy());
 assert.match(token,/^[-a-f0-9]+\.[a-f0-9]{64}$/);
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
 assert.equal((await handle(req(company+'revoke',{id:card},cookie))).status,401);
 assert.equal((await handle(req(company+'revoke',{id:card},'owner=fixture'))).status,200);
 assert.equal((await handle(req(path+'/exchange',{token}))).status,403);
 assert.equal((await handle(req(path+'/session',undefined,cookie))).status,403);
 assert.equal((await handle(req(path+'/payslips/'+card+'/'+org+'/context',undefined,cookie))).status,403);
});

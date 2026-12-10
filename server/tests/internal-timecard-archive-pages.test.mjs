import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {createTimecardsHandler,validArchiveListInput} from '../lib/timecards.server.mjs';
import {parseInternalArchive} from '../../src/hosted/internal-timecard-archive.ts';
import {ISSUER} from '../lib/provider-adapters.mjs';

const id=n=>'90000000-0000-4000-8000-'+String(n).padStart(12,'0');
const org=id(1),foreign=id(2),member=id(3),site=id(4),siteB=id(5),origin='https://timeax.example';
const today='2026-12-10',first='2026-12-01',createdAt='2026-12-10T09:00:00+00:00';
const row=n=>({id:id(n),dateFrom:first,dateTo:today,createdAt,worksiteId:site,worksiteName:'Fixture',paidMinutes:480});
const req=(data,from=origin)=>new Request(origin+'/api/timecards/'+org+'/archive-list',
 {method:'POST',headers:{Origin:from,'Content-Type':'application/json','Sec-Fetch-Site':'same-origin'},body:JSON.stringify(data)});
const page=items=>({organizationId:org,membershipId:member,items,next:null});
const active=(role,invoke)=>createTimecardsHandler({origin,resolveSession:async()=>({state:'verified',issuer:ISSUER,subject:'fixture',
  emailConfirmed:true,isAnonymous:false,expiresAt:Date.now()+10000,isActive:async()=>true,workspaceRole:role,workspaceMembershipId:member}),store:{invoke}});
test('validates exact archive filters and a complete cursor; same-origin and own membership only',async()=>{
 const good={worksiteId:site,dateFrom:first,dateTo:today,beforeDate:today,beforeId:id(20)};
 assert.ok(validArchiveListInput(good));
 for(const bad of [{limit:200},{beforeId:id(20)},{beforeDate:today},{dateFrom:'2026-02-31',dateTo:today},{dateFrom:today,dateTo:first},{dateTo:today},{worksiteId:null}]){
  assert.equal(validArchiveListInput(bad),false);
  assert.equal((await active('agency_admin',async()=>assert.fail())(req(bad))).status,400);
 }
 assert.equal((await active('worker',async()=>assert.fail())(req(good))).status,403);
 assert.equal((await active('agency_admin',async()=>assert.fail())(req(good,'https://different.example'))).status,403);
 const answer=await active('agency_admin',async(_,action,input)=>{
  assert.equal(action,'archive-list');assert.deepEqual(input,{...good,organizationId:org});
  return page([row(19)]);
 })(req(good));
 assert.equal(answer.status,200);assert.equal(answer.headers.get('cache-control'),'no-store, private');
 assert.deepEqual(parseInternalArchive(await answer.json(),org,member,{site,from:first,to:today},{dateTo:today,id:id(20)}).items,[row(19)]);
 const spoof=await active('agency_admin',async()=>({...page([row(19)]),membershipId:foreign}))(req(good));
 assert.equal(spoof.status,503);
 const accidentalDetail=await active('agency_admin',async()=>page([{...row(19),snapshot:{rows:[]}}]))(req(good));
 assert.equal(accidentalDetail.status,503);
 assert.throws(()=>parseInternalArchive(page([row(18),row(19)]),org,member,{},null));
});

test('app-first rollout can preserve old worker and agency live hours with no unbounded archive exposed',async()=>{
 for(const [role,err] of [
  ['agency_admin',{code:'22023',message:'Unknown action'}],
  ['worker',{code:'42501',message:'Agency administrator required'}]
 ]){
  const calls=[];
  const h=active(role,async(_,action)=>{
   calls.push(action);
   if(action==='context-live')throw Object.assign(Error(err.message),{code:err.code});
   return {organizationId:org,membershipId:member,role,archive:[row(19)],shifts:['fixture_live'],timeZone:'Europe/Warsaw'};
  });
  const result=await h(new Request(origin+'/api/timecards/'+org+'/context-live'));
  assert.equal(result.status,200);
  assert.deepEqual(await result.json(),{organizationId:org,membershipId:member,role,archive:[],archiveSites:[],archivePageEnabled:false,shifts:['fixture_live'],timeZone:'Europe/Warsaw'});
  assert.deepEqual(calls,['context-live','context']);
 }
 const unsafe=active('worker',async(_,action)=>{
  assert.equal(action,'context-live');
  throw Object.assign(Error('Agency membership required'),{code:'42501'});
 });
 assert.equal((await unsafe(new Request(origin+'/api/timecards/'+org+'/context-live'))).status,403);
});

const path=process.env.TIMEAX_PGLITE_MODULE;
test('isolated PostgreSQL: actual SQL branch pages ten across ties and rejects any non-agency role',{skip:!path},async()=>{
 const {PGlite}=await import(pathToFileURL(path).href);
 const db=new PGlite();
 const sql=readFileSync(new URL('../operator/internal-timecard-archive-pages.sql',import.meta.url),'utf8');
 const branch=sql.split('$new$')[1].split(" IF p_action IN ('context','context-live')")[0];
 try{
  await db.exec(`
   CREATE SCHEMA timeax_core;
   CREATE TABLE timeax_core.internal_timecards(id uuid PRIMARY KEY,organization_id uuid,worksite_id uuid,date_from date,date_to date,created_at timestamptz,snapshot jsonb);
   CREATE FUNCTION fixture(p_action text, p_input jsonb, member_role text) RETURNS jsonb
     LANGUAGE plpgsql AS $body$
   DECLARE org uuid:=(p_input->>'organizationId')::uuid; mem record;
   BEGIN
    SELECT member_role AS role,'${member}'::uuid AS id INTO mem;
    ${branch}
    RETURN '{}'::jsonb;
   END $body$;
  `);
  const query=async (opts={},role='agency_admin')=>(await db.query("SELECT fixture('archive-list',$1::jsonb,$2) AS result",[JSON.stringify({organizationId:org,...opts}),role])).rows[0].result;
  const put=async(i,tenant=org,place=site,dateFrom='2026-11-29',dateTo=today)=>
   db.query("INSERT INTO timeax_core.internal_timecards VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb)",[id(i),tenant,place,dateFrom,dateTo,createdAt,
    JSON.stringify({worksiteName:'Fixture',paidMinutes:480,rows:[{private:'never included'}]})]);
  for(let i=11;i<=32;i++)await put(i);
  await put(90,foreign);await put(91,org,siteB);await put(92,org,site,'2026-11-17','2026-11-28');
  const filter={worksiteId:site,dateFrom:first,dateTo:today};
  const p1=await query(filter);
  assert.equal(p1.items.length,10); assert.equal(p1.items[0].id,id(32)); assert.equal(p1.next.id,id(23));
  assert.ok(p1.items.every(row=>!('snapshot' in row)&&row.paidMinutes===480));
  await put(99);
  const p2=await query({...filter,beforeDate:p1.next.dateTo,beforeId:p1.next.id});
  const p3=await query({...filter,beforeDate:p2.next.dateTo,beforeId:p2.next.id});
  assert.equal(p2.items.length,10);assert.equal(p3.items.length,2);assert.equal(p3.next,null);
  assert.equal(new Set([...p1.items,...p2.items,...p3.items].map(r=>r.id)).size,22);
  assert.deepEqual((await query({...filter,worksiteId:siteB})).items.map(r=>r.id),[id(91)]);
  await assert.rejects(query(filter,'worker'),error=>error.code==='42501');
  await assert.rejects(query({beforeDate:today}),error=>error.code==='22023');
 }finally{await db.close()}
});

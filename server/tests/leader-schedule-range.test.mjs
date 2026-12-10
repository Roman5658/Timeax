import assert from 'node:assert/strict';
import {test} from 'node:test';
import {PGlite} from '@electric-sql/pglite';
import {ISSUER} from '../lib/provider-adapters.mjs';
import {createTeamHandler,createTeamStore,expandScheduleRange,TEAM_RANGE_SQL} from '../lib/team-workflow.server.mjs';

const origin='https://timeax.pl',uuid=n=>'10000000-1111-4111-8111-'+String(n).padStart(12,'0');
const organizationId=uuid(1),siteId=uuid(2),operationId=uuid(3),worker=uuid(4);
const payload={dateFrom:'2026-12-07',dateTo:'2026-12-13',startTime:'22:00',endTime:'06:00',weekdays:[1,3,5]};
const input={organizationId,siteId,operationId,recipients:[worker],payload};
const actor={state:'verified',issuer:ISSUER,subject:uuid(7),email:'fictional@example.test',emailConfirmed:true,isAnonymous:false,expiresAt:999,workspaceRole:'team_leader',isActive:async()=>true};
test('range creates only requested local weekdays with deterministic distinct idempotency keys',()=>{
 const rows=expandScheduleRange(input);
 assert.deepEqual(rows.map(r=>r.payload.localDate),['2026-12-07','2026-12-09','2026-12-11']);
 assert.equal(new Set(rows.map(r=>r.operationId)).size,3);
 assert.deepEqual([...new Set(rows.map(r=>r.payload.planBatchId))],[operationId]);
 assert.ok(expandScheduleRange({...input,operationId:uuid(98)}).every(row=>row.payload.planBatchId===uuid(98)));
 assert.deepEqual(rows,expandScheduleRange(input));
 assert.equal(rows[1].payload.startAt,'2026-12-09T21:00:00.000Z');
 assert.equal(rows[1].payload.endAt,'2026-12-10T05:00:00.000Z');
 for(const patch of [{dateTo:'2027-01-07'},{dateFrom:'2026-02-31'},{dateFrom:'2026-12-14'},{weekdays:[1,1]},{weekdays:[7]},{weekdays:[]},{endTime:'22:00'}]){
  assert.equal(expandScheduleRange({...input,payload:{...payload,...patch}}),undefined);
 }
 assert.equal(expandScheduleRange({...input,recipients:[worker,worker]}),undefined);
});
test('one SQL statement rolls back prior days when a later date fails existing scope validation',async()=>{
 const db=new PGlite();
 try{
  await db.exec(`
   CREATE SCHEMA timeax_api;
   CREATE TABLE fixture_plans(operation_id uuid PRIMARY KEY, day date NOT NULL);
   CREATE FUNCTION timeax_api.team_workflow(issuer text,subject text,action text,body jsonb,identity jsonb)
   RETURNS jsonb LANGUAGE plpgsql AS $$ BEGIN
    IF action<>'schedule' OR (body->'payload'->>'localDate')::date='2026-12-09' THEN
     RAISE EXCEPTION 'fixture assignment ended' USING ERRCODE='42501';
    END IF;
    INSERT INTO fixture_plans VALUES((body->>'operationId')::uuid,(body->'payload'->>'localDate')::date) ON CONFLICT DO NOTHING;
    RETURN jsonb_build_object('id',body->>'operationId','revision',1,'state','active');
   END $$;`);
  const store=createTeamStore({query:(sql,args)=>{assert.equal(sql,TEAM_RANGE_SQL);return db.query(sql,args)}});
  await assert.rejects(store.invoke(actor,'schedule-range',expandScheduleRange(input)),{code:'42501'});
  assert.equal((await db.query('SELECT count(*)::int AS n FROM fixture_plans')).rows[0].n,0);
  const two=expandScheduleRange({...input,payload:{...payload,weekdays:[1,5]}});
  const result=await store.invoke(actor,'schedule-range',two);
  assert.deepEqual(result.shifts.map(r=>r.id),two.map(r=>r.operationId));
  assert.deepEqual(await store.invoke(actor,'schedule-range',two),result);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM fixture_plans')).rows[0].n,2);
 }finally{await db.close()}
});
test('range HTTP requires signed-in foreman and keeps recipient scope through the existing RPC',async()=>{
 let session=actor,calls=[];
 const handle=createTeamHandler({origin,now:()=>1,resolveSession:async()=>session,store:{async invoke(s,action,rows){
  calls.push({s,action,rows});return {shifts:rows.map(r=>({id:r.operationId,revision:1,state:'active'}))};
 }}});
 const request=(body=input,from=origin)=>{const {organizationId:_,...send}=body;return new Request(origin+'/api/team/'+organizationId+'/schedule-range',{method:'POST',headers:{Origin:from,'Content-Type':'application/json'},body:JSON.stringify(send)})};
 assert.equal((await handle(request(input,'https://outside.test'))).status,403);
 assert.equal((await handle(request({...input,payload:{...payload,weekdays:[8]}}))).status,400);
 session={...actor,workspaceRole:'worker'};assert.equal((await handle(request())).status,403);
 assert.equal(calls.length,0);
 session=actor;const response=await handle(request());
 assert.equal(response.status,200);assert.equal((await response.json()).shifts.length,3);
 assert(calls[0].rows.every(r=>r.organizationId===organizationId&&r.siteId===siteId&&r.recipients[0]===worker&&r.payload.planBatchId===operationId));
});

import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {pushDestination} from '../lib/web-push.server.mjs';

const id=n=>'12345678-4321-4123-8123-'+String(n).padStart(12,'0');
const migration=async name=>(await readFile(new URL('../operator/'+name,import.meta.url),'utf8')).replace(/\r\n/g,'\n');

test('only a persisted ordinary foreman correction queues a private scoped push; worker edits, presence actions and rollbacks do not',async()=>{
 const db=new PGlite({username:'postgres'});
 try{
  await db.exec(`
   CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
   CREATE ROLE timeax_factory_timecards_login; CREATE ROLE timeax_web_push_login; CREATE ROLE timeax_inbox_login;
   CREATE SCHEMA timeax_core; CREATE SCHEMA timeax_push;
   CREATE TABLE timeax_core.identities(id uuid PRIMARY KEY,issuer text,active boolean);
   CREATE TABLE timeax_core.identity_issuers(issuer text PRIMARY KEY,active boolean);
   CREATE TABLE timeax_core.organizations(id uuid PRIMARY KEY,kind text,state text);
   CREATE TABLE timeax_core.memberships(id uuid PRIMARY KEY,organization_id uuid,identity_id uuid,role text,state text);
   CREATE TABLE timeax_core.worksites(id uuid PRIMARY KEY,owner_organization_id uuid);
   CREATE TABLE timeax_core.factory_timecard_shifts(id uuid PRIMARY KEY,worksite_id uuid,agency_id uuid,
     membership_id uuid,revision integer,state text,cancelled_at timestamptz,data jsonb);
   CREATE TABLE timeax_core.factory_timecard_events(worksite_id uuid,shift_id uuid,actor_identity uuid,operation_id uuid PRIMARY KEY,
     action text,input jsonb,result jsonb,before_record jsonb,after_record jsonb);
   CREATE TABLE timeax_push.subscriptions(id uuid PRIMARY KEY,identity_id uuid,expires_at timestamptz);
   CREATE TABLE timeax_push.jobs(subscription_id uuid,organization_id uuid,last_recipient uuid,notification_only boolean default false,
     payslip_id uuid,hours_reminder boolean not null default false,queued_at timestamptz default clock_timestamp(),
     UNIQUE NULLS NOT DISTINCT(subscription_id,organization_id,payslip_id,hours_reminder));
   INSERT INTO timeax_core.identity_issuers VALUES('fixture',true);
   INSERT INTO timeax_core.organizations VALUES('${id(1)}','agency','active'),('${id(2)}','factory','active'),('${id(3)}','factory','active'),('${id(4)}','agency','active');
   INSERT INTO timeax_core.identities VALUES('${id(11)}','fixture',true),('${id(12)}','fixture',true),('${id(13)}','fixture',true),('${id(14)}','fixture',true);
   INSERT INTO timeax_core.memberships VALUES('${id(21)}','${id(1)}','${id(11)}','worker','active'),
     ('${id(22)}','${id(2)}','${id(12)}','team_leader','active'),('${id(23)}','${id(3)}','${id(13)}','team_leader','active'),
     ('${id(24)}','${id(4)}','${id(14)}','worker','active');
   INSERT INTO timeax_core.worksites VALUES('${id(31)}','${id(2)}');
   INSERT INTO timeax_core.factory_timecard_shifts VALUES('${id(41)}','${id(31)}','${id(1)}','${id(21)}',1,'needs-review',NULL,'{}');
   INSERT INTO timeax_push.subscriptions VALUES ('${id(51)}','${id(11)}',now()+interval '1 day'),
     ('${id(52)}','${id(12)}',now()+interval '1 day'),('${id(53)}','${id(14)}',now()+interval '1 day');
  `);
  const existing=await migration('factory-receipt-notifications.sql');
  const helper=existing.slice(existing.indexOf('CREATE FUNCTION timeax_push.enqueue_notification'),existing.indexOf('CREATE FUNCTION timeax_core.capture_factory_receipt_notice'));
  assert.ok(helper.includes('INSERT INTO timeax_push.jobs'));
  await db.exec(helper);
  await db.exec(await migration('foreman-correction-push.sql'));
  const acl=(await db.query("SELECT has_function_privilege('authenticated','timeax_core.capture_foreman_correction_push()','execute') AS app, has_function_privilege('timeax_factory_timecards_login','timeax_core.capture_foreman_correction_push()','execute') AS rpc")).rows[0];
  assert.deepEqual(acl,{app:false,rpc:false});
  const rows=async()=>(await db.query('SELECT subscription_id,organization_id,last_recipient,notification_only FROM timeax_push.jobs')).rows;
  // Same real table-event boundary and row snapshots written by factory_timecards: first update the row, then write the immutable event.
  const correct=async(actor,op,{action='correct',state='needs-confirmation',wrongRecipient=false,rollback=false}={})=>{
   await db.exec('BEGIN');
   const {row:before}=(await db.query("SELECT to_jsonb(s) row FROM timeax_core.factory_timecard_shifts s WHERE id=$1",[id(41)])).rows[0];
   const {row:after}=(await db.query("UPDATE timeax_core.factory_timecard_shifts s SET revision=revision+1,state=$1,data=$2::jsonb WHERE id=$3 RETURNING to_jsonb(s) row",[state,JSON.stringify({privateReason:'fixture-employee-note',paidMinutes:457}),id(41)])).rows[0];
   await db.query("INSERT INTO timeax_core.factory_timecard_events VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)",[id(31),id(41),actor,id(op),action,{reason:'fixture-employee-note'},
      {id:id(41),revision:after.revision,state},before,wrongRecipient?{...after,agency_id:id(4),membership_id:id(24)}:after]);
   await db.exec(rollback?'ROLLBACK':'COMMIT');
  };
  await correct(id(11),61,{state:'needs-review'}); // self correction
  await correct(id(13),62); // unrelated factory's leader
  await correct(id(12),63,{wrongRecipient:true});
  await correct(id(12),64,{action:'presence-correct'}); // existing presence trigger remains responsible
  await correct(id(12),65,{rollback:true});
  assert.deepEqual(await rows(),[]);
  await correct(id(12),66);
  await correct(id(12),67);
  assert.deepEqual(await rows(),[{subscription_id:id(51),organization_id:id(1),last_recipient:id(21),notification_only:true}]);
  assert.equal(pushDestination(id(1),undefined,false,true).path,'/workspace/'+id(1)+'/notifications');
  assert.equal(JSON.stringify(await rows()).includes('fixture-employee-note'),false);
  await db.exec('DELETE FROM timeax_push.jobs; DELETE FROM timeax_push.subscriptions WHERE identity_id=\''+id(11)+'\';');
  await correct(id(12),68);
  assert.deepEqual(await rows(),[]); // no enrolled device, correction still committed
  assert.equal((await db.query('SELECT count(*)::int n FROM timeax_core.factory_timecard_events WHERE operation_id=$1',[id(68)])).rows[0].n,1);
 }finally{await db.close()}
});

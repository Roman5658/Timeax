import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {ISSUER} from '../lib/provider-adapters.mjs';

const id=n=>'60000000-0000-4000-8000-'+String(n).padStart(12,'0');
const org=id(1), otherOrg=id(2), worker=id(3), otherWorker=id(4), admin=id(5);
const read=name=>readFile(new URL('../operator/'+name,import.meta.url),'utf8').then(s=>s.replaceAll('\r\n','\n'));
const defSql="select pg_get_functiondef('timeax_api.inbox(text,text,text,jsonb)'::regprocedure) as definition";
const sha=s=>createHash('sha256').update(s).digest('hex');
test('real inbox migration keeps schedule dispositions private and restricts factory notices to their worker',async()=>{
 const db=new PGlite();await db.waitReady;
 try{
  await db.exec([
   'CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;',
   'CREATE SCHEMA timeax_core; CREATE SCHEMA timeax_api; CREATE SCHEMA timeax_team;',
   'CREATE TABLE timeax_core.organizations(id uuid PRIMARY KEY,state text);',
   'CREATE TABLE timeax_core.identity_issuers(issuer text PRIMARY KEY,active boolean);',
   'CREATE TABLE timeax_core.identities(id uuid PRIMARY KEY,issuer text,subject text,active boolean);',
   'CREATE TABLE timeax_core.memberships(id uuid PRIMARY KEY,identity_id uuid,organization_id uuid,organization_kind text,state text,role text);',
   'CREATE TABLE timeax_core.factory_timecard_events(id uuid PRIMARY KEY,action text,after_record jsonb,result jsonb,created_at timestamptz);',
   'CREATE TABLE timeax_core.received_factory_timecards(id uuid PRIMARY KEY,created_at timestamptz,date_from date,date_to date,agency_id uuid,leader_membership_id uuid,snapshot jsonb);',
   'CREATE TABLE timeax_core.agency_worker_join_events(agency_id uuid,membership_id uuid,joined_at timestamptz);',
   'CREATE TABLE timeax_core.member_display_names(organization_id uuid,membership_id uuid,display_name text,reference_no int);',
   'CREATE TABLE timeax_core.agency_worker_join_reads(agency_id uuid,membership_id uuid,reader_id uuid);',
   'CREATE TABLE timeax_core.earlier_shift_requests(id uuid,worker_id uuid,input jsonb,submitted_at timestamptz,agency_id uuid,state text,worksite_id uuid);',
   'CREATE TABLE timeax_core.worksites(id uuid,owner_organization_id uuid,name text);',
   'CREATE TABLE timeax_core.backdated_shift_notices(shift_id uuid,source text,membership_id uuid,local_date date,submitted_at timestamptz,agency_id uuid);',
   'CREATE TABLE timeax_core.backdated_shift_notice_reads(shift_id uuid,source text,reader_id uuid);',
   'CREATE TABLE timeax_team.entries(id uuid,kind text,sender uuid); CREATE TABLE timeax_team.deliveries(entry_id uuid,recipient uuid);',
  ].join('\n'));
  await db.exec(await read('inbox.sql'));
  const current=(await db.query(defSql)).rows[0].definition;
  // Reconstruct the observed pre-migration definition using the previous two
  // reviewed SQL changes, without storing or reading any production data.
  const receipts=await read('factory-receipt-notifications.sql');
  const get=key=>receipts.match(new RegExp(key+' constant text:=\\$[ab]\\$([\\s\\S]*?)\\$[ab]\\$'))[1];
  const base=current.replace('r.reader_id=m.identity_id','r.reader_id=m.id')
   .replace(get('old_states'),get('new_states')).replace(get('old_set'),get('new_set'));
  assert.equal(sha(base),'22dece66b9ca28a0afcc34761ff171114ec0e3ee261cf0211392df0adf7ee650');
  // The actual deployed definition has nine CRLF terminators in the request query.
  const deployed=base.replace(/(^   'requests',[\s\S]*?^     \),'\[\]'\) ELSE '\[\]' END,\n)/m,block=>block.replaceAll('\n','\r\n'));
  assert.equal(sha(deployed),'9e69b5a6d99a7feec166205950b28ea70a1f2063bcfd0cc55529fde14a36db50');
  await db.exec(deployed);
  assert.equal(sha((await db.query(defSql)).rows[0].definition),sha(deployed));
  await db.exec(receipts.slice(receipts.indexOf('ALTER TABLE timeax_core.inbox_dispositions'),receipts.indexOf('-- A generic notification tap')));
  await db.exec(await read('worker-factory-notice-dispositions.sql'));
  assert.equal(sha((await db.query(defSql)).rows[0].definition),'fc9b452130e42612e9dc5d5434db9fa534dcb62e5f99f66cf742283940659a3c');
  for(const scope of [org,otherOrg])await db.query("insert into timeax_core.organizations values ($1,'active')",[scope]);
  await db.query('insert into timeax_core.identity_issuers values ($1,true)',[ISSUER]);
  for(const [member,subject,role] of [[worker,'worker','worker'],[otherWorker,'other','worker'],[admin,'admin','agency_admin']]){
   const identity=id(Number(member.slice(-1))+10);
   await db.query('insert into timeax_core.identities values ($1,$2,$3,true)',[identity,ISSUER,subject]);
   await db.query("insert into timeax_core.memberships values ($1,$2,$3,'agency','active',$4)",[member,identity,org,role]);
  }
  for(const [event,kind,member,scope,offset,result] of [
   [id(21),'review-request-reject',worker,org,0,{}],
   [id(22),'presence-correct',otherWorker,org,0,{}],
   [id(23),'presence-cancel',worker,otherOrg,0,{}],
   [id(24),'presence-cancel',worker,org,31,{}],
   [id(25),'worker-request-review',worker,org,0,{}],
   [id(26),'presence-select-nfc',worker,org,0,{hoursChanged:false}],
   [id(27),'presence-select-foreman',worker,org,0,{hoursChanged:true}],
  ])await db.query("insert into timeax_core.factory_timecard_events values ($1,$2,$3,$4,now()-($5::int*interval '1 day'))",
    [event,kind,{membership_id:member,agency_id:scope},result,offset]);
  const schedule=id(30),otherSchedule=id(31);
  await db.query("insert into timeax_team.entries values ($1,'schedule', $3),($2,'schedule', $3)",[schedule,otherSchedule,admin]);
  await db.query('insert into timeax_team.deliveries values ($1,$3),($1,$4),($2,$4)',[schedule,otherSchedule,worker,otherWorker]);
  await db.exec('SET SESSION AUTHORIZATION timeax_inbox_login');
  const invoke=async (subject='worker',action='context',extra={})=>(await db.query('select timeax_api.inbox($1,$2,$3,$4) value',
    [ISSUER,subject,action,{...extra,organizationId:org}])).rows[0].value;
  const set=(event=id(21),state='archived',subject='worker',kind='factory-presence')=>invoke(subject,'set',{id:event,state,kind});
  await assert.rejects(set(otherSchedule,'archived','worker','team-notice'),{code:'42501'});
  assert.equal((await set(schedule,'archived','worker','team-notice')).state,'archived');
  assert.equal((await invoke()).states['team-notice-'+schedule],'archived');
  assert.equal((await invoke('other')).states['team-notice-'+schedule],undefined);
  assert.equal((await set(schedule,'active','worker','team-notice')).state,'active');
  assert.equal((await set(schedule,'deleted','worker','team-notice')).state,'deleted');
  assert.equal((await invoke('other')).states['team-notice-'+schedule],undefined);
  assert.equal((await invoke()).factoryPresenceActions,true);
  assert.equal((await invoke('admin')).factoryPresenceActions,false);
  for(const event of [id(22),id(23),id(24),id(25),id(26),id(28)])await assert.rejects(set(event),{code:'42501'});
  await assert.rejects(set(id(21),'archived','other'),{code:'42501'});
  await assert.rejects(set(id(21),'archived','admin'),{code:'42501'});
  await assert.rejects(set(id(21),'archived','worker','factory-shift'),{code:'42501'});
  assert.equal((await set(id(27))).state,'archived');
  assert.equal((await set()).state,'archived');
  assert.equal((await invoke()).states['factory-presence-'+id(21)],'archived');
  assert.equal((await invoke('other')).states['factory-presence-'+id(21)],undefined);
  assert.equal((await set(id(21),'active')).state,'active');
  assert.equal((await set(id(21),'deleted')).state,'deleted');
  assert.equal((await set(id(21),'active')).state,'deleted');
  assert.equal((await invoke()).states['factory-presence-'+id(21)],'deleted');
  await db.exec('SET SESSION AUTHORIZATION postgres');
  assert.equal((await db.query('select count(*)::int as total from timeax_core.factory_timecard_events')).rows[0].total,7);
  assert.equal((await db.query('select count(*)::int as total from timeax_team.entries')).rows[0].total,2);
  assert.equal((await db.query('select count(*)::int as total from timeax_team.deliveries')).rows[0].total,3);
 }finally{await db.close()}
});

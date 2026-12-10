import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

test('both timesheet destinations archive the server name at send time, never an input or subsequent rename',async()=>{
 const db=new PGlite();
 try{
  await db.exec(`
   CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE ROLE timeax_factory_timecards_login;
   CREATE SCHEMA timeax_core;
   CREATE TABLE timeax_core.memberships(id uuid,organization_id uuid,organization_kind text,role text,state text);
   CREATE TABLE timeax_core.worksites(id uuid,owner_organization_id uuid);
   CREATE TABLE timeax_core.leader_display_names(membership_id uuid,first_name text,last_name text);
   CREATE TABLE timeax_core.received_factory_timecards(worksite_id uuid,leader_membership_id uuid,snapshot jsonb);
   CREATE TABLE timeax_core.factory_own_staff_deliveries(worksite_id uuid,leader_id uuid,snapshot jsonb);
  `);
  const id=n=>'90000000-0000-4000-8000-'+String(n).padStart(12,'0'),f=id(1),leader=id(2),site=id(3),other=id(4),missing=id(5);
  await db.query("insert into timeax_core.memberships values ($1,$2,'factory','team_leader','active')",[leader,f]);
  await db.query('insert into timeax_core.worksites values ($1,$2),($3,$4)',[site,f,other,id(6)]);
  await db.query("insert into timeax_core.leader_display_names values ($1,'Jan','Kowalski')",[leader]);
  await db.exec(await readFile(new URL('../operator/factory-timesheet-sender-name.sql',import.meta.url),'utf8'));
  const tables=['received_factory_timecards','factory_own_staff_deliveries'];
  const write=async(table,site,sender,json={paidMinutes:480})=>(await db.query('insert into timeax_core.'+table+' values ($1,$2,$3) returning snapshot',[site,sender,json])).rows[0].snapshot;
  for(const t of tables){
   assert.deepEqual(await write(t,site,leader,{paidMinutes:480,senderName:'client input'}),{paidMinutes:480,senderName:'Jan Kowalski'});
   for(const [w,m] of [[other,leader],[site,null],[site,missing]])assert.deepEqual(await write(t,w,m,{paidMinutes:480,senderName:'client input'}),{paidMinutes:480});
  }
  await db.query("update timeax_core.leader_display_names set first_name='Adam' where membership_id=$1",[leader]);
  for(const t of tables){
   assert.equal((await write(t,site,leader)).senderName,'Adam Kowalski');
   assert.equal((await db.query('select count(*)::int as n from timeax_core.'+t+" where snapshot->>'senderName'='Jan Kowalski'")).rows[0].n,1);
  }
  assert.equal((await db.query("select has_function_privilege('authenticated','timeax_core.capture_timesheet_sender_name()','EXECUTE') as allowed")).rows[0].allowed,false);
 }finally{await db.close();}
});

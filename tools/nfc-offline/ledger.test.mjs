import {test} from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import {randomUUID} from 'node:crypto';import {PGlite} from '@electric-sql/pglite';
test('PostgreSQL replay ledger preserves normal high water, admits unused delayed marks, rejects replay/old epoch, and retains exact receipt',async()=>{
 const db=new PGlite();await db.exec('CREATE SCHEMA timeax_core;CREATE TABLE timeax_core.nfc_calendar_cards(id uuid PRIMARY KEY,organization_id uuid,worksite_id uuid,active boolean,direct_calendar boolean,verified_at timestamptz,last_counter integer);');
 await db.exec(await readFile(new URL('./ledger-draft.sql',import.meta.url),'utf8'));
 const card=randomUUID(),org=randomUUID(),site=randomUUID(),member=randomUUID(),actor=randomUUID(),other=randomUUID(),id=randomUUID();
 await db.query('INSERT INTO timeax_core.nfc_calendar_cards VALUES($1,$2,$3,true,true,clock_timestamp(),100)',[card,org,site]);
 const scalar=async(sql,params)=>Object.values((await db.query(sql,params)).rows[0])[0];
 assert.equal(await scalar('SELECT timeax_core.nfc_offline_enable_epoch($1)',[card]),true);
 const time=new Date((await scalar('SELECT clock_timestamp()'))).toISOString();
 const submit=(counter,eventId=id,who=member,wsite=site,action='start')=>scalar('SELECT timeax_core.nfc_offline_enqueue_verified($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',[eventId,card,counter,who,org,wsite,actor,'a'.repeat(64),action,time,time]);
 // This emulates the exact online hook plus existing high-water update in one transaction.
 for(let n=103;n<=150;n++){await db.exec('BEGIN');assert.equal(await scalar('SELECT timeax_core.nfc_offline_consume_online_counter($1,$2)',[card,n]),true);await db.query('UPDATE timeax_core.nfc_calendar_cards SET last_counter=$2 WHERE id=$1',[card,n]);await db.exec('COMMIT')}
 assert.equal(await submit(100),null);assert.equal(await submit(103),null);assert.deepEqual(await submit(101),{id,state:'pending_review'});assert.deepEqual(await submit(101),{id,state:'pending_review'});assert.equal(await submit(101,randomUUID(),other),null);assert.equal(await submit(102,id,member,randomUUID()),null);assert.equal(await submit(102,id),null);assert.equal(await scalar('SELECT last_counter FROM timeax_core.nfc_calendar_cards WHERE id=$1',[card]),150);
 const futureId=randomUUID();assert.deepEqual(await submit(152,futureId),{id:futureId,state:'pending_review'});assert.equal(await scalar('SELECT timeax_core.nfc_offline_consume_online_counter($1,$2)',[card,152]),false);assert.equal(await scalar('SELECT timeax_core.nfc_offline_consume_online_counter($1,$2)',[card,151]),true);
 assert.equal(Number(await scalar('SELECT count(*) FROM timeax_core.nfc_offline_pending')),2);
 await db.query('UPDATE timeax_core.nfc_calendar_cards SET verified_at=clock_timestamp(),last_counter=200 WHERE id=$1',[card]);assert.equal(await submit(201,randomUUID()),null);assert.equal(await scalar('SELECT timeax_core.nfc_offline_enable_epoch($1)',[card]),true);assert.equal(await submit(201,randomUUID()),null); // old capture predates epoch
 await db.close();
});

test('Roman exact 25 online + 1 offline + 24 online, start and end; delayed worker does not disturb 49 others',async()=>{
 const db=new PGlite();await db.exec('CREATE SCHEMA timeax_core;CREATE TABLE timeax_core.nfc_calendar_cards(id uuid PRIMARY KEY,organization_id uuid,worksite_id uuid,active boolean,direct_calendar boolean,verified_at timestamptz,last_counter integer);CREATE TABLE online_fixture(member uuid PRIMARY KEY,start_at timestamptz,end_at timestamptz);');
 await db.exec(await readFile(new URL('./ledger-draft.sql',import.meta.url),'utf8'));
 const card=randomUUID(),org=randomUUID(),site=randomUUID(),workers=Array.from({length:50},()=>({member:randomUUID(),actor:randomUUID()}));
 const scalar=async(sql,params)=>Object.values((await db.query(sql,params)).rows[0])[0];
 const t=new Date(await scalar('SELECT clock_timestamp()'));const date=t.toISOString().slice(0,10);const endCandidate=new Date(date+'T13:00:00Z');const d=new Date(+endCandidate-(t<endCandidate?86400000:0)).toISOString().slice(0,10);const start=d+'T05:00:00.000Z',end=d+'T13:00:00.000Z',enrolled=d+'T04:00:00.000Z';
 await db.query('INSERT INTO timeax_core.nfc_calendar_cards VALUES($1,$2,$3,true,true,$4,100)',[card,org,site,enrolled]);
 await db.query('INSERT INTO timeax_core.nfc_offline_epochs(card_id,generation,baseline,enabled_at) VALUES($1,$2,100,$2)',[card,enrolled]);
 const offline=workers[25];
 for(const [phase,observed] of [['start',start],['end',end]]){
  const base=phase==='start'?100:150;
  for(let i=0;i<50;i++){
   if(i===25)continue; // phone disconnected: local event had counter 126 or 176
   const counter=base+i+1,w=workers[i];
   await db.exec('BEGIN');
   assert.equal(await scalar('SELECT timeax_core.nfc_offline_consume_online_counter($1,$2)',[card,counter]),true,phase+' worker '+i);
   await db.query('UPDATE timeax_core.nfc_calendar_cards SET last_counter=$2 WHERE id=$1',[card,counter]);
   if(phase==='start')await db.query('INSERT INTO online_fixture VALUES($1,$2,NULL)',[w.member,observed]);
   else await db.query('UPDATE online_fixture SET end_at=$2 WHERE member=$1',[w.member,observed]);
   await db.exec('COMMIT');
  }
  assert.equal(Number(await scalar('SELECT count(*) FROM online_fixture')),49);
 }
 assert.equal(Number(await scalar('SELECT count(*) FROM online_fixture WHERE end_at IS NOT NULL AND end_at-start_at=interval \'8 hours\'')),49);
 assert.equal(Number(await scalar('SELECT count(*) FROM timeax_core.nfc_offline_pending')),0);
 const before=(await db.query('SELECT * FROM online_fixture ORDER BY member')).rows;
 const startId=randomUUID(),endId=randomUUID();
 const send=(id,counter,action,observed)=>scalar('SELECT timeax_core.nfc_offline_enqueue_verified($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',[id,card,counter,offline.member,org,site,offline.actor,'a'.repeat(64),action,observed,enrolled]);
 assert.deepEqual(await send(startId,126,'start',start),{id:startId,state:'pending_review'});
 assert.deepEqual(await send(endId,176,'end',end),{id:endId,state:'pending_review'});
 assert.deepEqual(await send(startId,126,'start',start),{id:startId,state:'pending_review'});
 assert.deepEqual(await send(endId,176,'end',end),{id:endId,state:'pending_review'});
 const delayed=(await db.query('SELECT membership_id,action,observed_at,received_at,counter FROM timeax_core.nfc_offline_pending ORDER BY observed_at')).rows;
 assert.equal(delayed.length,2);assert.equal(delayed[0].membership_id,offline.member);assert.equal(delayed[1].membership_id,offline.member);
 assert.equal(delayed[0].counter,126);assert.equal(delayed[1].counter,176);assert.equal(+new Date(delayed[0].observed_at),+new Date(start));assert.equal(+new Date(delayed[1].observed_at),+new Date(end));
 assert.equal(+new Date(delayed[1].observed_at)-+new Date(delayed[0].observed_at),8*3600000);
 assert.ok(+new Date(delayed[0].received_at)>+new Date(end));
 assert.deepEqual((await db.query('SELECT * FROM online_fixture ORDER BY member')).rows,before);
 assert.equal(Number(await scalar('SELECT count(*) FROM timeax_core.nfc_offline_consumed')),100);
 assert.equal(await scalar('SELECT last_counter FROM timeax_core.nfc_calendar_cards WHERE id=$1',[card]),200);
 // Replayed proof with new ID must not create another pending row.
 assert.equal(await send(randomUUID(),126,'start',start),null);
 assert.equal(await send(randomUUID(),176,'end',end),null);
 assert.equal(Number(await scalar('SELECT count(*) FROM timeax_core.nfc_offline_pending')),2);
 await db.close();
});

test('lost online claim/record: only same verified member and action reconcile; online completion and delayed pending exclude each other; epochs reset safely',async()=>{
 const db=new PGlite();await db.exec('CREATE SCHEMA timeax_core;CREATE TABLE timeax_core.nfc_calendar_cards(id uuid PRIMARY KEY,organization_id uuid,worksite_id uuid,active boolean,direct_calendar boolean,verified_at timestamptz,last_counter integer);');await db.exec(await readFile(new URL('./ledger-draft.sql',import.meta.url),'utf8'));
 const card=randomUUID(),org=randomUUID(),site=randomUUID(),member=randomUUID(),actor=randomUUID(),other=randomUUID(),otherActor=randomUUID(),event=randomUUID();
 const scalar=async(sql,params)=>Object.values((await db.query(sql,params)).rows[0])[0];await db.query('INSERT INTO timeax_core.nfc_calendar_cards VALUES($1,$2,$3,true,true,clock_timestamp(),100)',[card,org,site]);
 await db.exec('UPDATE timeax_core.nfc_offline_control SET enabled=true');assert.equal(await scalar('SELECT timeax_core.nfc_offline_enable_epoch($1)',[card]),true);const t=new Date(await scalar('SELECT clock_timestamp()')).toISOString();
 const reserve=async(n,action,offer)=>{assert.equal(await scalar('SELECT timeax_core.nfc_offline_consume_online_counter($1,$2,$3,$4,$5,$6)',[card,n,member,actor,action,offer]),true);await db.query('UPDATE timeax_core.nfc_calendar_cards SET last_counter=$2 WHERE id=$1',[card,n])};
 const can=offer=>scalar('SELECT timeax_core.nfc_offline_online_can_record($1,$2,$3,$4)',[card,member,actor,offer]);
 const mark=(n,id,action='start',who=member,acting=actor,observed=t)=>scalar('SELECT timeax_core.nfc_offline_enqueue_verified($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',[id,card,n,who,org,site,acting,'c'.repeat(64),action,observed,t]);
 const a='a'.repeat(64),b='b'.repeat(64),result=randomUUID();await reserve(101,'start',a);assert.equal(await can(a),true);
 assert.equal(await mark(101,randomUUID(),'start',other,otherActor),null);assert.equal(await mark(101,randomUUID(),'end'),null);
 assert.deepEqual(await mark(101,event),{id:event,state:'pending_review'});assert.equal(await can(a),false);assert.deepEqual(await mark(101,event),{id:event,state:'pending_review'});
 await reserve(102,'end',b);assert.equal(await can(b),true);await db.query('SELECT timeax_core.nfc_offline_online_committed($1,$2,$3,$4,$5)',[card,member,actor,b,result]);assert.equal(await can(b),false);
 const receipt=randomUUID();assert.deepEqual(await mark(102,receipt,'end'),{id:receipt,state:'already_recorded'});assert.deepEqual(await mark(102,receipt,'end'),{id:receipt,state:'already_recorded'});assert.equal(await mark(102,randomUUID(),'end'),null);assert.equal(await mark(102,randomUUID(),'end',other,otherActor),null);assert.equal(Number(await scalar('SELECT count(*) FROM timeax_core.nfc_offline_pending')),1);
 await db.query('UPDATE timeax_core.nfc_calendar_cards SET direct_calendar=false WHERE id=$1',[card]);assert.ok(await scalar('SELECT disabled_at IS NOT NULL FROM timeax_core.nfc_offline_epochs WHERE card_id=$1',[card]));await db.query('UPDATE timeax_core.nfc_calendar_cards SET direct_calendar=true WHERE id=$1',[card]);assert.equal(await scalar('SELECT baseline FROM timeax_core.nfc_offline_epochs WHERE card_id=$1',[card]),102);assert.equal(await mark(103,randomUUID()),null); // old timestamp predates reenable
 const fresh=new Date(await scalar('SELECT clock_timestamp()')).toISOString();assert.equal((await mark(103,randomUUID(),'start',member,actor,fresh))?.state,'pending_review');
 await db.close();
});

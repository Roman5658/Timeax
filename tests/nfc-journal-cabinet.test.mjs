import test from 'node:test';
import assert from 'node:assert/strict';
import {canOpenNfcJournal,journalCards,journalDate,parseStationaryJournal,stationaryJournalEndpoint} from '../src/hosted/stationary-journal-scope.ts';
const id=n=>'90000000-0000-4000-8000-'+String(n).padStart(12,'0');
const org=id(1),site=id(2),card=id(3),foreign=id(4),member=id(5);
const stamp=Date.parse('2026-12-17T23:10:00Z'),day='2026-12-18';
test('the shortcut is off without capability and appears only in the two matching admin cabinets',()=>{
 const ops=['profile','nfcCardJournal'];
 for(const [role,kind] of [['agency_admin','agency'],['factory_admin','factory']]){
  assert.equal(canOpenNfcJournal(role,kind,ops),true);
  assert.equal(canOpenNfcJournal(role,kind,['profile']),false);
 }
 for(const [role,kind] of [['worker','agency'],['team_leader','factory'],['accountant','agency'],['agency_admin','factory'],['factory_admin','agency']]){
  assert.equal(canOpenNfcJournal(role,kind,ops),false);
 }
});
test('journal query only uses a selected authorized site and uses correct cabinet endpoint',()=>{
 assert.equal(stationaryJournalEndpoint('agency',org,site,[site]),'/api/agency-profile/'+org+'/worksite/'+site+'/stationary-card');
 assert.equal(stationaryJournalEndpoint('factory',org,site,[site]),'/api/factory-profile/'+org+'/worksite/'+site+'/stationary-card');
 assert.equal(stationaryJournalEndpoint('agency',org,foreign,[site]),undefined);
 assert.equal(stationaryJournalEndpoint('agency','../factory',site,[site]),undefined);
 assert.throws(()=>journalCards({organizationId:foreign,worksiteId:site,cards:[]},org,site));
 const status={organizationId:org,worksiteId:site,cards:[{id:card,verifiedAt:new Date(stamp).toISOString(),journalReady:true},{id:foreign,verifiedAt:new Date(stamp).toISOString()}]};
 assert.deepEqual(journalCards(status,org,site).map(x=>x.id),[card]);
});
test('Warsaw-day and card scoping are checked, and no private proof is taken into UI',()=>{
 assert.equal(journalDate(stamp),day);
 const event={membershipId:member,at:stamp,name:'Fixture',event:'verified-tap',secret:'discard'};
 const v={cardId:card,day,more:false,items:[event,{...event,event:'break-start'}]};
 assert.deepEqual(parseStationaryJournal(v,card,day).items.map(x=>[x.name,x.event,x.secret]),[['Fixture','verified-tap',undefined],['Fixture','break-start',undefined]]);
 assert.throws(()=>parseStationaryJournal(v,foreign,day));
 assert.throws(()=>parseStationaryJournal({...v,day:'2026-12-17'},card,'2026-12-17'));
 assert.throws(()=>parseStationaryJournal({...v,items:[{...event,event:'unknown'}]},card,day));
});

test('approved server cursor travels as an opaque token only on a partial, scope-matched page',()=>{
 const base={cardId:card,day,more:true,items:[]};
 const next='a'.repeat(43);
 assert.equal(parseStationaryJournal({...base,next},card,day).next,next);
 assert.throws(()=>parseStationaryJournal({...base,next:'/another-cabinet'},card,day));
 assert.throws(()=>parseStationaryJournal({...base,next,more:false},card,day));
});

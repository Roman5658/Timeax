import test from 'node:test';
import assert from 'node:assert/strict';
import {timecardMonth} from '../src/hosted/timecard-calendar.ts';
import {productionTimecardExport} from '../src/hosted/timecard-production-export.ts';

test('month grid clips the report, sums separate shifts and preserves absences alongside recorded time',()=>{
 const shift=(membershipId,localDate,paidMinutes)=>({membershipId,data:{localDate,paidMinutes}});
 const rows=[shift('a','2028-02-01',480),shift('a','2028-02-02',120),shift('a','2028-02-02',180),
  shift('b','2028-02-02',360),shift('a','2028-02-29',480),shift('a','2028-03-01',480)];
 const absence=(membershipId,name,from,to)=>({membershipId,name,ranges:[{from,to}]});
 const absences=[absence('a','Ann','2028-01-31','2028-02-02'),absence('c','Cara','2028-02-04','2028-02-05'),absence('d','Dan','2028-02-01','2028-02-01')];
 const result=timecardMonth('2028-02','2028-02-02','2028-02-29',rows,absences,new Map([['a','Ann'],['b','Bob']]),'en');
 assert.equal(result.days.length,29);
 assert.equal(result.days[0].inScope,false);
 assert.equal(result.days[5].weekend,true);
 assert.equal(result.days[28].inScope,true);
 assert.deepEqual(result.workers.map(p=>[p.name,p.total]),[['Ann',780],['Bob',360],['Cara',0]]);
 assert.deepEqual(result.workers[0].cells.get('2028-02-02'),{minutes:300,shifts:2,absent:true});
 assert.equal(result.workers[2].cells.get('2028-02-04').absent,true);
 assert.equal(result.totals.get('2028-02-02'),660);
 assert.equal(result.total,1140);
});

test('production export includes recorded and assigned people only for the selected organization, site and period',()=>{
 const scope={from:'2026-11-01',to:'2026-11-30'},org='agency',admin='admin',site='plant';
 const shift=(membershipId,worksiteId,localDate)=>({id:membershipId,membershipId,worksiteId,worksiteName:worksiteId,revision:1,state:'recorded',data:{localDate,startTime:'06:00',paidMinutes:480,grossMinutes:480}});
 const context={organizationId:org,membershipId:admin,role:'agency_admin',timeZone:'Europe/Warsaw',worksites:[{id:site,name:'Plant'},{id:'other',name:'Other'}],
 shifts:[shift('recorded',site,'2026-11-02'),shift('other-shift','other','2026-11-02'),shift('october',site,'2026-10-31')]};
 const assign=(membershipId,worksiteId=site,organizationId=org,startsAt='2026-11-10T00:00:00Z',endsAt=null)=>({membershipId,worksiteId,organizationId,startsAt,endsAt,state:'active',role:'worker'});
 const setup={memberships:[{id:admin,organizationId:org,role:'agency_admin'}],worksites:[{id:site,ownerId:org,organizationId:org,ownerKind:'agency'}],
 workers:['zero','other-site','foreign','future','ended'].map(id=>({id,organizationId:id==='foreign'?'foreign':org})),
 assignments:[assign('zero'),assign('other-site','other'),assign('foreign',site,'foreign'),assign('future',site,org,'2026-12-01T00:00:00Z'),
 assign('ended',site,org,'2026-10-01T00:00:00Z','2026-10-31T23:00:00Z')]};
 const report=productionTimecardExport(context,setup,undefined,site,scope,x=>x,()=>undefined,'en');
 assert.deepEqual(report.rows.map(r=>r.membershipId),['recorded']);
 assert.deepEqual(report.exportRoster,[{id:'zero',name:'zero'}]);
 assert.equal(report.paidMinutes,480);
 assert.throws(()=>productionTimecardExport({...context,membershipId:'not-admin'},setup,undefined,site,scope,x=>x,()=>undefined,'en'),/denied/);
 const emptyHours=productionTimecardExport({...context,shifts:[]},setup,undefined,site,scope,x=>x,()=>undefined,'en');
 assert.equal(emptyHours.paidMinutes,0);
 assert.deepEqual(emptyHours.exportRoster,[{id:'zero',name:'zero'}]);
});

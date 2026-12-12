import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readForemanHoursContext} from '../src/hosted/foreman-hours-context.ts';

const organizationId='10000000-0000-4000-8000-000000000001',membershipId='10000000-0000-4000-8000-000000000002';
const fixture={organizationId,membershipId,role:'team_leader',sites:[],agencies:[],workers:[],assignments:[],placements:[],shifts:[],archive:[]};

test('read operations never request all foreman receipt snapshots and reject a wrong archive/month echo',async t=>{
 const location=globalThis.location,fetch=globalThis.fetch;
 t.after(()=>{globalThis.location=location;globalThis.fetch=fetch});
 globalThis.location=new URL('https://timeax.pl');
 const urls=[];let response={...fixture,scopeMonth:'2026-12'};
 globalThis.fetch=async(path,init)=>{urls.push([path,init.method]);return Response.json(response)};
 assert.equal((await readForemanHoursContext(organizationId,membershipId,'2026-12')).scopeMonth,'2026-12');
 assert.deepEqual(urls[0],['/api/factory-timecards/'+organizationId+'/context?month=2026-12','GET']);
 response={...fixture,archiveOmitted:true};
 assert.equal((await readForemanHoursContext(organizationId,membershipId)).archiveOmitted,true);
 assert.deepEqual(urls[1],['/api/factory-timecards/'+organizationId+'/context?archive=none','GET']);
 response={...fixture,scopeMonth:'2026-11'};
 await assert.rejects(readForemanHoursContext(organizationId,membershipId,'2026-12'),{message:'unavailable'});
 await assert.rejects(readForemanHoursContext(organizationId,membershipId),{message:'unavailable'});
 response={...fixture,membershipId:'10000000-0000-4000-8000-000000000003',archiveOmitted:true};
 await assert.rejects(readForemanHoursContext(organizationId,membershipId),{message:'denied'});
});

test('dashboard and bell share one validated read; an update and other scopes read independently',async()=>{
 const {createCabinetHoursReader}=await import('../src/hosted/worker-factory-hours-read.ts');
 let calls=0,next;
 const load=()=>{calls++;return new Promise(resolve=>{next=resolve})};
 const signal=new AbortController().signal;
 const reader=createCabinetHoursReader(organizationId,membershipId,load,x=>x);
 const other=createCabinetHoursReader(organizationId,'other',load,x=>x);
 const dashboard=reader.read(signal,'calendar'),bell=reader.read(signal,'bell');
 await Promise.resolve();
 assert.equal(calls,1);next(fixture);
 assert.equal(await dashboard,fixture);
 assert.equal(await bell,fixture);
 const event=new Event('change');reader.invalidate(event);
 const subsequent=reader.read(signal,'calendar');reader.invalidate(event);
 await Promise.resolve();assert.equal(calls,2);
 const updated={...fixture,shifts:[{}]};next(updated);assert.equal(await subsequent,updated);
 const second=other.read(signal,'bell');
 await Promise.resolve();assert.equal(calls,3);
 next({...fixture,membershipId:'other'});assert.equal((await second).membershipId,'other');
});

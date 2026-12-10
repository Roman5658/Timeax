import {isScopedFactoryReceiptRead} from '../lib/factory-receipt-history.server.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createFactoryTimecardsHandler} from '../lib/factory-timecards.server.mjs';
import {ISSUER} from '../lib/provider-adapters.mjs';
const id=n=>'90000000-0000-4000-8000-'+String(n).padStart(12,'0');
const org=id(1),member=id(2),site=id(3),lead=id(4),worker=id(5),agency=id(6),other=id(7),zero=id(8);
const origin='https://timeax.example.test',month='2026-12',at=Date.parse('2026-12-10T18:00Z');
const route='/api/factory-timecards/'+org+'/context';
const params=new URLSearchParams({month,teamAt:site,leader:lead});
test('factory overview permits only verified factory admins and serves aggregate hours for exactly their selected team',async()=>{
 let role='factory_admin',kind='factory',calls=[];
 const a=(membershipId,extra={})=>({worksiteId:site,membershipId,agencyId:agency,agencyName:'Company',leaderId:lead,...extra});
 const s=(n,membership_id,extra={},data={})=>({id:id(n),agency_id:agency,worksite_id:site,membership_id,...extra,data:{localDate:'2026-12-01',endAt:'2026-12-01T10:00Z',paidMinutes:480,comment:'private',...data}});
 const input={organizationId:org,membershipId:member,role,factoryAdminRead:true,scopeMonth:month,sites:[{id:site,factoryId:org}],agencies:[],workers:[],placements:[],
  assignments:[a(worker),a(other,{leaderId:id(40)}),a(zero),a(id(40),{validUntil:'2026-12-02T00:00Z'})],archive:[{never:'expose'}],
  shifts:[s(9,worker),s(9,worker),s(10,other),s(11,worker,{worksite_id:other}),s(12,worker,{tentative:true}),s(13,worker,{}, {nfcPresence:'cancelled'}),s(14,worker,{}, {localDate:'2026-11-30'}),s(15,worker,{}, {endAt:'2026-12-31T10:00Z'})]};
 const handle=createFactoryTimecardsHandler({origin,now:()=>at,
  resolveSession:async()=>({state:'verified',issuer:ISSUER,subject:'fixture',emailConfirmed:true,isAnonymous:false,expiresAt:at+60000,isActive:async()=>true,workspaceRole:role,workspaceOrganizationKind:kind,workspaceMembershipId:member}),
  store:{async invoke(actor,action,body){calls.push([action,body]);return input;}}
 });
 const get=query=>handle(new Request(origin+route+(query?'?'+query:'')));
 const response=await get(params);assert.equal(response.status,200);
 assert.deepEqual(await response.json(),{organizationId:org,membershipId:member,siteId:site,leaderId:lead,month,workers:[
  {id:worker,agencyId:agency,agencyName:'Company',minutes:480},{id:zero,agencyId:agency,agencyName:'Company',minutes:0}]});
 assert.deepEqual(calls.shift(),['context',{organizationId:org,month}]);
 assert.equal((await get(month?'month='+month:'')).status,403);
 assert.equal((await get(params+'&leader='+lead)).status,400);
 role='team_leader';assert.equal((await get(params)).status,403);
 role='factory_admin';kind='agency';assert.equal((await get(params)).status,403);
 assert.equal(calls.length,0);
 kind='factory';assert.equal((await get(new URLSearchParams({month,teamAt:other,leader:lead}))).status,503);
 const legacy=await get();assert.equal(legacy.status,200);assert.deepEqual((await legacy.json()).shifts,[]);
});

test('the production query envelope admits only the strict read shape',()=>{
 const url=new URL(origin+route+'?'+params);
 assert.equal(isScopedFactoryReceiptRead('GET',url),true);
 assert.equal(isScopedFactoryReceiptRead('POST',url),false);
 assert.equal(isScopedFactoryReceiptRead('GET',new URL(url+'&extra=true')),false);
});

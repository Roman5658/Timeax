import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createWorkspaceCommercialAccess} from '../server/lib/subscription-access-policy.mjs';
const a='agency-one',b='other-location', period=(from,to,organizationId=a)=>({from,to,organizationId});
const row=(from,to,available=to,organizationId=a)=>({versionId:'v1',organizationId,billingWorkspaceId:organizationId,workStartedAt:from,workEndedAt:to,versionAvailableAt:available});
const view=(now,periods=[period(100,200)],overrides={})=>createWorkspaceCommercialAccess({organizationId:a,now,ledger:{organizationId:a,periods,confirmed:true,...overrides}});
test('turning off recurring payment does not shorten paid period; archive is read-only at expiry',()=>{
 assert.equal(view(199).mayWrite,true);
 const access=view(200);
 assert.equal(access.mode,'archive');assert.equal(access.mayWrite,false);
 assert.equal(access.mayReadVersion(row(130,190)),true);
 assert.equal(access.mayReadVersion(row(190,200)),false);
 assert.equal(access.mayReadVersion(row(190,198,200)),false);
});
test('worker records during the gap are not unlocked by a later payment',()=>{
 const old=row(150,160), gap=row(210,220), newRow=row(301,310);
 const before=view(250);assert.equal(before.mayReadVersion(old),true);assert.equal(before.mayReadVersion(gap),false);
 const returned=view(320,[period(100,200),period(300,400)]);
 assert.equal(returned.mayWrite,true);assert.equal(returned.mayReadVersion(old),true);
 assert.equal(returned.mayReadVersion(gap),false);assert.equal(returned.mayReadVersion(newRow),true);
 assert.equal(returned.mayReadVersion(row(190,195,305)),false,'retroactive version not assigned to a later period');
 assert.equal(returned.mayReadVersion(row(299,301)),false,'night shift across unpaid boundary needs a scoped split');
});
test('continuous renewal retains overnight shifts; future periods not active early',()=>{
 const active=view(210,[period(100,200),period(200,300)]);
 assert.equal(active.mayReadVersion(row(190,205)),true);
 assert.equal(view(250,[period(100,200),period(300,400)]).mayWrite,false);
});
test('scope mismatch or failed ledger read does not grant data, including same-NIP sibling',()=>{
 const one=view(180);
 assert.equal(one.mayReadVersion(row(150,160,160,b)),false);
 assert.equal(view(180,[period(100,200,b)]).mode,'unavailable');
 assert.equal(view(180,undefined,{confirmed:false}).mayReadVersion(row(150,160)),false);
 assert.equal(view(180,[]).mode,'inactive');
});

test('factory plan covers only factory-owned staff; a connected agency is a separate payer/workspace',()=>{
 const factory='company';
 const access=createWorkspaceCommercialAccess({organizationId:factory,now:180,ledger:{organizationId:factory,confirmed:true,periods:[period(100,200,factory)]}});
 const own=row(125,140,140,factory);
 assert.equal(access.mayReadVersion(own),true);
 assert.equal(access.mayReadVersion({...own,billingWorkspaceId:a}),false);
 const ended=createWorkspaceCommercialAccess({organizationId:factory,now:220,ledger:{organizationId:factory,confirmed:true,periods:[period(100,200,factory)]}});
 assert.equal(ended.mayReadVersion(own),true);
 assert.equal(ended.mayReadVersion(row(205,210,210,factory)),false);
 assert.equal(view(220,[period(100,300)]).mayReadVersion(row(205,210)),true);
});

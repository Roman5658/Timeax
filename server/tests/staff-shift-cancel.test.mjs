import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createTimecardsHandler} from '../lib/timecards.server.mjs';
import {createFactoryTimecardsHandler} from '../lib/factory-timecards.server.mjs';
import {ISSUER} from '../lib/provider-adapters.mjs';
import {ownStaffResult} from '../lib/factory-own-staff.server.mjs';
const id=n=>'34000000-0000-4000-8000-'+String(n).padStart(12,'0');
const org=id(1),worker=id(2),shift=id(3),site=id(4),op=id(5),origin='https://timeax.example.test';
const input={id:shift,worksiteId:site,revision:7,operationId:op,confirmed:true,reason:'  Was not on site  '};
for(const [prefix,create,roles] of [['timecards',createTimecardsHandler,['agency_admin']],['factory-timecards',createFactoryTimecardsHandler,['agency_admin','team_leader']]]){
 test(prefix+' only accepts staff deletion with exact target, revision, confirmation and reason',async()=>{
  let role='worker',calls=0,out={id:shift,revision:8,cancelled:true,debug:'private'},failure;
  const handler=create({origin,resolveSession:async()=>({workspaceRole:role,workspaceMembershipId:worker,state:'verified',issuer:ISSUER,subject:'fixture',emailConfirmed:true,isAnonymous:false,expiresAt:10,isActive:async()=>true}),now:()=>1,
   store:{async invoke(actor,action,body){calls++;assert.equal(action,'staff-cancel');assert.equal(actor.subject,'fixture');
    assert.deepEqual(body,{...input,reason:'Was not on site',organizationId:org});if(failure)throw {code:failure};return out;}}});
  const run=(body=input,from=origin)=>handler(new Request(origin+'/api/'+prefix+'/'+org+'/staff-cancel',{method:'POST',headers:{origin:from,'content-type':'application/json'},body:JSON.stringify(body)}));
  for(const name of ['worker','accountant','factory_admin',...(!roles.includes('team_leader')?['team_leader']:[])]){
   role=name;assert.equal((await run()).status,403);
  }
  role=roles[0];
  for(const invalid of [{...input,reason:''},{...input,reason:'a\nb'},{...input,reason:'ab\u202e'},{...input,confirmed:false},
   {...input,revision:0},{...input,revision:3.14},{...input,membershipId:worker},{...input,organizationId:org}]){
   assert.equal((await run(invalid)).status,400);
  }
  assert.equal((await run(input,'https://different.example')).status,403);
  assert.equal(calls,0);
  for(const name of roles){role=name;const response=await run();assert.equal(response.status,200);assert.deepEqual(await response.json(),{id:shift,revision:8,cancelled:true})}
  out={...out,revision:7};assert.equal((await run()).status,503);
  out={...out,revision:8,cancelled:false};assert.equal((await run()).status,503);
  for(const [code,error] of [['P0001','period-closed'],['23505','conflict'],['P0002','unresolved']]){
   failure=code;const response=await run();assert.equal(response.status,409);assert.deepEqual(await response.json(),{error});
  }
 });
}
test('own staff confirmation only succeeds for matching cancelled revision',()=>{
 const row={organizationId:org,id:shift,worksiteId:site,membershipId:worker,source:'manual',status:'cancelled',revision:8,
  data:{localDate:'2026-10-25',startAt:'2026-10-25T06:00:00Z',endAt:'2026-10-25T14:00:00Z',paidMinutes:480,grossMinutes:480}};
 const check=r=>ownStaffResult('own-staff-cancel',r,org,input,'team_leader',id(6));
 assert.equal(check(row),true);
 assert.equal(check({...row,revision:7}),false);
 assert.equal(check({...row,status:'pending'}),false);
});

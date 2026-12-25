import {test} from 'node:test';
import assert from 'node:assert/strict';
import {checkInstalledLaunch} from '../src/hosted/pwa-launch.ts';

const origin='https://timeax.pl';
const organizationId='11111111-1111-4111-8111-111111111111';
const membershipId='22222222-2222-4222-8222-222222222222';
const hint={organizationId,membershipId};
const exact='/api/workspace-access/'+organizationId;
const session='/v1/session/timeax-email';
function response(url,body,status=200){
 const result=Response.json(body,{status,headers:{'Cache-Control':'private, no-store'}});
 Object.defineProperty(result,'url',{value:url});
 return result;
}
test('a responsive but slow remembered route does not fan out into duplicate discovery',async()=>{
 const paths=[],handoffs=[];
 const now=new Date(),expiry=new Date(+now+60_000);
 const result=await checkInstalledLaunch(origin,async(url,init)=>{
  const path=new URL(url).pathname;paths.push(path);
  if(path===session)return response(url,{version:1,state:'verified',verified:true,serverTime:now.toISOString(),expiresAt:expiry.toISOString(),grants:[],capabilities:{login:false,verify:false,agencyRegistration:true,logout:true},selfService:true,workerSelfService:true,agencyOperations:[]});
  assert.equal(path,exact);
  await new Promise((resolve,reject)=>{
   const timer=setTimeout(resolve,2200);
   init.signal.addEventListener('abort',()=>{clearTimeout(timer);reject(new Error('aborted'))},{once:true});
  });
  assert.equal(init.signal.aborted,false);
  return response(url,{version:1,state:'ready',organization:{id:organizationId,kind:'agency'},membership:{id:membershipId,role:'worker'},worksites:[]});
 },new AbortController().signal,'app',(...args)=>handoffs.push(args),hint);
 assert.deepEqual(result,{state:'workspace',path:'/workspace/'+organizationId});
 assert.deepEqual(paths,[session,exact]);
 assert.equal(handoffs[0][2].membership.id,membershipId);
});

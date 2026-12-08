import assert from 'node:assert/strict';
import test from 'node:test';
import {createStationaryAgencyHandler} from '../../tools/nfc-stationary-web/registry-http.mjs';

const origin='https://timeax.pl',issuer='fixture-issuer';
const id=n=>'10000000-0000-4000-8000-00000000000'+n;
const scope={organizationId:id(1),worksiteId:id(2)};
const value={enabled:true,earlyMinutes:20,lateMinutes:5};
const url=origin+'/api/agency-profile/'+scope.organizationId+'/worksite/'+scope.worksiteId+'/stationary-card';
function fixture({anonymous=false,oldDb=false}={}){
 const calls=[];
 const handler=createStationaryAgencyHandler({origin,issuer,
  resolveManagedSession:async()=>anonymous?null:{state:'verified',issuer,emailConfirmed:true,isAnonymous:false,subject:id(3),
   pushSessionKey:'a'.repeat(64),expiresAt:Date.now()+60000},
  store:{
   settings:async(actor,site,action,body)=>{
    calls.push({actor,site,action,body});
    return {...scope,mode:'nfc_stationary',cards:[],...(oldDb?{}:{planWindow:body.savePlanWindow??{...value,enabled:false}})};
   },
   begin(){throw Error()},readPending(){throw Error()},verifyCounter(){throw Error()}
  },
  vault:{open(){throw Error()},seal(){throw Error()}}});
 const save=(planWindow=value,host=origin,extra={})=>handler(new Request(url,{method:'POST',
  headers:{origin:host,'content-type':'application/json'},body:JSON.stringify({action:'save-plan-window',planWindow,...extra})}));
 return {calls,handler,save};
}
test('NFC plan-window capability is readable and OFF until agency saves',async()=>{
 const {calls,handler,save}=fixture();
 const read=await handler(new Request(url));
 assert.equal(read.status,200);
 assert.equal((await read.json()).planWindow.enabled,false);
 assert.deepEqual(calls[0].body,{});
 const saved=await save();
 assert.equal(saved.status,200);
 assert.deepEqual((await saved.json()).planWindow,value);
 assert.deepEqual(calls[1].site,scope);
 assert.equal(calls[1].action,'status');
 assert.deepEqual(calls[1].body,{savePlanWindow:value});
 assert.match(saved.headers.get('cache-control'),/no-store/);
});
test('NFC plan window rejects foreign origin, no session, ambiguous or out-of-range values',async()=>{
 const {calls,save}=fixture();
 assert.equal((await save(value,'https://different.example')).status,403);
 assert.equal((await fixture({anonymous:true}).save()).status,401);
 for(const bad of [{...value,earlyMinutes:61},{...value,lateMinutes:-1},{...value,lateMinutes:0.5},
   {...value,enabled:'true'},{...value,worksiteId:id(8)}])assert.equal((await save(bad)).status,400);
 assert.equal((await save(value,origin,{worksiteId:id(9)})).status,400);
 assert.equal(calls.length,0);
});
test('older database omits the setting and cannot report a successful save',async()=>{
 const {handler,save}=fixture({oldDb:true});
 const read=await handler(new Request(url));
 assert.equal(read.status,200);
 assert.equal(Object.hasOwn(await read.json(),'planWindow'),false);
 assert.equal((await save()).status,403);
});

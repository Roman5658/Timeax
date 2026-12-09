import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createAccountAdminHandler,managedAccountAdmin} from '../lib/account-admin.mjs';
const origin='https://timeax.pl',token='x'.repeat(43),id='22222222-2222-4222-8222-222222222222',email='only-fixture@example.test';
const keySha=createHash('sha256').update(token).digest('hex');

test('owner account removal requires the exact account preview and typed email',async()=>{
 let seen=[],revoked=[],now=0;
 const handler=createAccountAdminHandler({origin,keySha,revoked:id=>revoked.push(id),now:()=>now,lane:{async query(_,args){
   seen.push(args);
   const [action]=args;
   const result=action==='list'?{accounts:[]}:action==='preview'?{state:'preview',id,email,scope:'signup-only',canDelete:true}:{state:'deleted',id};
   return {rows:[{result}]};
 }}});
 const send=(v,key=token,from=origin)=>handler(new Request(origin+'/api/timeax/account-admin',{method:'POST',headers:{Origin:from,Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify(v)}));
 assert.equal((await send({action:'list',after:null},'no')).status,401);
 assert.equal((await send({action:'list',after:null},token,'https://elsewhere.test')).status,403);
 assert.equal((await send({action:'delete',id,email})).status,400);
 assert.equal(seen.length,0);
 const verification=await (await send({action:'preview',id})).json();
 assert.equal((await send({action:'delete',token:verification.token,email:'wrong@example.test'})).status,409);
 assert.equal((await send({action:'delete',token:verification.token,email})).status,200);
 assert.equal((await send({action:'delete',token:verification.token,email})).status,409);
 assert.deepEqual(revoked,[id]);
 assert.deepEqual(seen,[['preview',id,null],['delete',id,email]]);
 const second=await (await send({action:'preview',id})).json();
 now=120001;
 assert.equal((await send({action:'delete',token:second.token,email})).status,409);
});

test('account admin remains disabled unless independently configured',()=>{
 assert.equal(managedAccountAdmin({TIMEAX_ACCOUNT_ADMIN_KEY_SHA256:keySha}),null);
 assert.ok(managedAccountAdmin({TIMEAX_ACCOUNT_ADMIN_KEY_SHA256:keySha,TIMEAX_ACCOUNT_ADMIN_DB:token,TIMEAX_ACCOUNT_ADMIN_RPC_SHA256:keySha}));
});


test('owner overview and organization directory use scoped reads with bounded projections',async()=>{
 const calls=[];
 const summary={accounts:25,verifiedAccounts:22,agencies:4,factories:2,newAgencies30d:1};
 const organizations=Array.from({length:51},(_,i)=>({id:`33333333-3333-4333-8333-${String(i+100).padStart(12,'0')}`, name:'Fixture '+i,kind:'agency',state:'active',activeMembers:2,privateField:'not-for-response'}));
 const handler=createAccountAdminHandler({origin,keySha,revoked:()=>assert.fail('Read must not revoke a session'),lane:{
  async query(_,params){
   calls.push(params);
   const result=params[0]==='summary'?summary:params[0]==='organizations'?{organizations}:
    {accounts:[{id,email,createdAt:'2026-11-20T00:00:00Z',verified:true,privateField:'not-for-response'}]};
   return {rows:[{result}]};
  },
 }});
 const send=(v,key=token)=>handler(new Request(origin+'/api/timeax/account-admin',{method:'POST',headers:{Origin:origin,Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify(v)}));
 assert.equal((await send({action:'summary'},'wrong')).status,401);
 assert.equal((await send({action:'summary',after:null})).status,400);
 assert.equal((await send({action:'organizations',after:'bad-cursor'})).status,400);
 assert.equal((await send({action:'list',after:null,search:'x'.repeat(255)})).status,400);
 assert.equal(calls.length,0);
 assert.deepEqual(await (await send({action:'summary'})).json(),summary);
 const orgs=await (await send({action:'organizations',after:id})).json();
 assert.equal(orgs.organizations.length,50);
 assert.equal(orgs.next,organizations[49].id);
 assert.equal(Object.hasOwn(orgs.organizations[0],'privateField'),false);
 const accountList=await (await send({action:'list',after:null,search:'Fixture%'})).json();
 assert.equal(accountList.accounts.length,1);
 assert.equal(Object.hasOwn(accountList.accounts[0],'privateField'),false);
 assert.deepEqual(calls,[['summary',null,null],['organizations',id,null],['list',null,'Fixture%']]);
});

test('owner summary fails closed for impossible metrics',async()=>{
 const handler=createAccountAdminHandler({origin,keySha,revoked:()=>{},lane:{async query(){
  return {rows:[{result:{accounts:-1,verifiedAccounts:0,agencies:0,factories:0,newAgencies30d:0}}]};
 }}});
 const res=await handler(new Request(origin+'/api/timeax/account-admin',{method:'POST',
  headers:{Origin:origin,Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({action:'summary'})}));
 assert.equal(res.status,503);
 assert.equal(res.headers.get('Cache-Control'),'private, no-store');
});


test('test agency reset exposes impact and confirms only the exact server-bound preview',async()=>{
 const org='33333333-3333-4333-8333-333333333333',revision='a'.repeat(64),calls=[],revoked=[];
 let changed=false;
 const impact={workerAccountsKept:2,payslipsKept:1,worksitesRemoved:1,shiftsRemoved:3};
 const handler=createAccountAdminHandler({origin,keySha,revoked:x=>revoked.push(x),lane:{async query(_,args){
  calls.push(args);
  return {rows:[{result:args[0]==='preview'?{state:'preview',id,email,scope:'test-agency',canDelete:true,reset:{organizationId:org,organizationName:'Fixture',revision,impact,privateNote:'hidden'}}:changed?{state:'changed'}:{state:'deleted',id}}]};
 }}});
 const send=(v,key=token)=>handler(new Request(origin+'/api/timeax/account-admin',{method:'POST',headers:{Origin:origin,Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify(v)}));
 const preview=await (await send({action:'preview',id})).json();
 assert.deepEqual(preview.reset,{organizationName:'Fixture',impact});
 const reset={action:'delete-test-agency',token:preview.token,confirmed:true};
 assert.equal((await send(reset,'wrong')).status,401);
 assert.equal((await send({...reset,confirmed:false})).status,400);
 assert.equal((await send({...reset,organizationId:'another'})).status,400);
 assert.equal((await send({action:'delete',token:preview.token,email})).status,409);
 assert.equal(calls.length,1);
 changed=true;
 assert.equal((await send(reset)).status,409);
 assert.deepEqual(calls.at(-1),['delete-test-agency',id,JSON.stringify({email,organizationId:org,revision})]);
 assert.equal(revoked.length,0);
 assert.equal((await send(reset)).status,409);
 changed=false;
 const next=await (await send({action:'preview',id})).json();
 assert.equal((await send({...reset,token:next.token})).status,200);
 assert.deepEqual(revoked,[id]);
});


test('shared admin confirmation never takes the target role or account details from the browser',async()=>{
 const revision='f'.repeat(64),org='33333333-3333-4333-8333-333333333333',calls=[];
 let scope='test-worker';
 const h=createAccountAdminHandler({origin,keySha,revoked:()=>{},lane:{async query(_,args){
  calls.push(args);
  const reset=scope==='test-worker'
   ?{revision,impact:{membershipsRemoved:1,payslipsRemoved:2,shiftsRemoved:3}}
   :{revision,organizationId:org,organizationName:'Factory',impact:{workerAccountsKept:2,payslipsKept:0,worksitesRemoved:1,shiftsRemoved:3}};
  return {rows:[{result:args[0]==='preview'?{state:'preview',id,email,scope,canDelete:true,reset}:{state:'deleted',id}}]};
 }}});
 const send=v=>h(new Request(origin+'/api/timeax/account-admin',{method:'POST',headers:{Origin:origin,Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(v)}));
 const worker=await (await send({action:'preview',id})).json();
 assert.deepEqual(worker.reset,{impact:{membershipsRemoved:1,payslipsRemoved:2,shiftsRemoved:3}});
 assert.equal((await send({action:'delete-test-agency',token:worker.token,confirmed:true})).status,409);
 assert.equal((await send({action:'delete-test-account',token:worker.token,confirmed:true,scope:'test-factory'})).status,400);
 assert.equal((await send({action:'delete-test-account',token:worker.token,confirmed:true})).status,200);
 assert.deepEqual(calls.at(-1),['delete-test-worker',id,JSON.stringify({email,revision})]);
 scope='test-factory';
 const factory=await (await send({action:'preview',id})).json();
 assert.equal(factory.reset.organizationName,'Factory');
 assert.equal((await send({action:'delete-test-account',token:factory.token,confirmed:true})).status,200);
 assert.deepEqual(calls.at(-1),['delete-test-factory',id,JSON.stringify({email,organizationId:org,revision})]);
});

test('cohort reset is off by default, NFC hold never receives a token, and apply sends only an approved revision',async()=>{
 const ids=Array.from({length:5},(_,i)=>'12345678-1234-4123-8123-'+String(i+1).padStart(12,'0'));
 const summary={accounts:5,verifiedAccounts:5,agencies:1,factories:1,newAgencies30d:1};
 const rev='a'.repeat(64),impact={accounts:5,organizations:2,shifts:15,activeCards:1,cardRecords:8,connections:1,placements:1};
 const states=['agency','factory','reviewer','worker','worker'];
 const accounts=states.map((kind,i)=>({kind,email:'fixture-'+i+'@example.test'}));
 const revoked=[],seen=[];let hold=true;
 const lane={async query(_,args){seen.push(args);
  const [action]=args;
  if(action==='summary')return {rows:[{result:summary}]};
  if(action==='preview-test-cohort')return {rows:[{result:{state:'preview',revision:rev,impact,accounts,nfcRecoveryRequired:hold}}]};
  if(action==='delete-test-cohort')return {rows:[{result:{state:'deleted',ids}}]};
  throw Error('unexpected command');
 }};
 const req=(body,bearer=token)=>new Request(origin+'/api/timeax/account-admin',{method:'POST',
  headers:{origin,authorization:'Bearer '+bearer,'content-type':'application/json'},body:JSON.stringify(body)});
 const options={origin,keySha,revoked:id=>revoked.push(id),lane};
 const off=createAccountAdminHandler(options);
 assert.equal((await off(req({action:'preview-test-cohort'}))).status,400);
 assert.deepEqual(seen,[]);
 const on=createAccountAdminHandler({...options,testCohortEnabled:true});
 assert.equal((await on(req({action:'preview-test-cohort'},'invalid'))).status,401);
 assert.equal((await (await on(req({action:'summary'}))).json()).testCohortEnabled,true);
 const held=await (await on(req({action:'preview-test-cohort'}))).json();
 assert.equal(held.token,null);assert.equal(held.nfcRecoveryRequired,true);assert.equal(held.revision,undefined);
 assert.equal((await on(req({action:'delete-test-cohort',token:'unbound',confirmed:true}))).status,409);
 hold=false;
 const p=await (await on(req({action:'preview-test-cohort'}))).json();
 assert.equal(p.token.length,43);assert.deepEqual(p.impact,impact);assert.equal(p.revision,undefined);
 assert.equal((await on(req({action:'delete-test-cohort',token:p.token,confirmed:true,ids}))).status,400);
 const deleted=await (await on(req({action:'delete-test-cohort',token:p.token,confirmed:true}))).json();
 assert.deepEqual(deleted,{state:'deleted',count:5});assert.deepEqual(seen.at(-1),['delete-test-cohort',null,rev]);assert.deepEqual(revoked,ids);
 assert.equal((await on(req({action:'delete-test-cohort',token:p.token,confirmed:true}))).status,409);
});
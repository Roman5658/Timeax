import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {loadedWorkerPayslip} from '../src/hosted/worker-payslip-open.ts';

const org='agency-a',worker='worker-a',id='issued-a';
const doc=(id,agencyId=org,workerKey=worker)=>({id,document:{source:{agencyId,workerKey}}});
const receipt=doc(id);
const context={role:'worker',organizationId:org,membershipId:worker,published:[receipt]};

test('a worker opens exactly their already validated issued payslip, not another workspace, worker or draft',()=>{
 assert.equal(loadedWorkerPayslip(context,org,id),receipt);
 assert.equal(loadedWorkerPayslip(undefined,org,id),undefined);
 assert.equal(loadedWorkerPayslip(context,org,'draft'),undefined);
 assert.equal(loadedWorkerPayslip(context,'agency-b',id),undefined);
 assert.equal(loadedWorkerPayslip({...context,role:'agency_admin'},org,id),undefined);
 assert.equal(loadedWorkerPayslip({...context,membershipId:'worker-b'},org,id),undefined);
 assert.equal(loadedWorkerPayslip({...context,published:[doc(id,'agency-b')]},org,id),undefined);
});

test('open current cached page locally; off-page deep links use only exact authorized read',()=>{
 const source=readFileSync(new URL('../src/hosted/PayslipsPage.tsx',import.meta.url),'utf8');
 const worker=source.indexOf("if(readId&&scope?.role==='worker')"),request=source.indexOf('await payslipsCall(organizationId,action');
 assert.ok(worker>=0&&request>worker);
 assert.match(source.slice(worker,request),/loadedWorkerPayslip\(scope,organizationId,readId\)[\s\S]*openPublication\(scope,receipt\);return;/);
 assert.match(source,/receipt\.id!==readId\|\|scope\.role==='worker'&&receipt\.document\.source\.workerKey!==scope\.membershipId/);
 assert.match(source,/onPublicationOpened\(receipt\.id\)/);
 assert.match(source,/deepLink\.current=key;void act\('read\/'\+target\)/);
 assert.match(source,/onClick=\{\(\)=>void act\('read\/'\+p\.id\)\}/);
 assert.match(source,/showRows&&<>\{s\.rows\.map/);
 assert.match(source,/'context\?workerPublicationPage='\+encodeURIComponent\(currentCursor\)/);
});

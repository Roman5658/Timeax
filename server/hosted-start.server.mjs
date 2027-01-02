import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {assembleRuntime} from './lib/runtime.mjs';
import {assembleHostedEmailAuth} from './lib/hosted-email-auth.mjs';
import {createRuntimeServer,createDeferredRuntime} from './lib/node-host.mjs';
import {createHostedPublicSource} from './lib/public-abuse-gate.mjs';
import {loadHostedConfiguration,targetNode} from './lib/hosted-config.mjs';
const root=path.dirname(fileURLToPath(import.meta.url));
let phase='config';
const safeFailures=new Map([
 ['Managed self-service secrets incomplete','self-service-environment'],
 ['Ambiguous self-service configuration','self-service-ambiguous'],
 ['Independent onboarding credentials required','self-service-credentials'],
 ['Invalid webhook configuration','webhook-format'],
 ['DB lane configuration denied','db-settings'],
 ['DB CA invalid','db-ca'],
 ['DB TLS identity not verified','db-tls'],
 ['DB role preflight denied','db-role-policy'],
 ['RPC definition missing','db-functions'],
 ['RPC fingerprint preflight denied','db-function-fingerprint'],
 ['timeout exceeded when trying to connect','db-connect-timeout'],
 ['Query read timeout','db-query-timeout'],
 ['Expected explicit canonical HTTPS email profile','public-origin'],
 ['Pinned registration database definitions required','db-fingerprints-config'],
 ['Explicit public email profile and secret mounts required','public-config-shape'],
]);
function safeStartupFailure(error){
 const files=new Set(['timeax-public-auth.json','timeax-pending-password','timeax-database-ca','timeax-webhook-secret']);
 const name=typeof error?.path==='string'?path.basename(error.path):'';
 if(error?.code==='ENOENT')return files.has(name)?'missing-'+name:'required-file-missing';
 if(error?.code==='28P01'||error?.code==='28000')return 'db-authentication';
 if(['SELF_SIGNED_CERT_IN_CHAIN','UNABLE_TO_VERIFY_LEAF_SIGNATURE','ERR_TLS_CERT_ALTNAME_INVALID','ERR_OSSL_PEM_NO_START_LINE'].includes(error?.code))return 'certificate-invalid';
 if(error instanceof SyntaxError&&phase==='config')return 'config-json';
 return safeFailures.get(error?.message)??'unclassified';
}
try{
 const config=await loadHostedConfiguration({root,configPath:process.env.TIMEAX_RUNTIME_CONFIG});
 const port=Number(process.env.PORT??10000),bind=process.env.TIMEAX_BIND??'127.0.0.1';
 if(!Number.isInteger(port)||port<0||port>65535||!['127.0.0.1','0.0.0.0'].includes(bind))throw Error('Listener configuration denied');
 // Listen before the heavy lane preflights: the landing page and static
 // assets answer immediately on a cold start, while API requests receive
 // an honest 503 {error:'warming'} until assembly finishes. No database
 // operation runs before its lane preflight, exactly as before; only the
 // listener no longer waits for them.
 phase='runtime';
 const assembly=(async()=>config.mode==='public-email-v1'
  ?assembleHostedEmailAuth(config):assembleRuntime(config))();
 const runtime=createDeferredRuntime(assembly);
 phase='listener';
 const server=await createRuntimeServer({runtime,origin:config.origin,publicDir:path.join(root,'public'),
  publicSource:createHostedPublicSource(process.env),deferCompression:true});
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,bind,resolve)});
 console.log(JSON.stringify({state:'warming',port:server.address().port,targetNode:targetNode(process.versions.node)}));
 // A warming API must never be silent: name the wait in the logs every
 // 20s so a stuck assembly is diagnosable from one line.
 const warmingSince=Date.now();
 const warmingWatchdog=setInterval(()=>console.warn(JSON.stringify(
  {state:'warming',waitingSeconds:Math.round((Date.now()-warmingSince)/1000),
   detail:'lane assembly still running; API answers 503 warming'})),20000);
 warmingWatchdog.unref();
 let closing=false;for(const sig of ['SIGTERM','SIGINT'])process.on(sig,()=>{if(closing)return;closing=true;runtime.stopPush();server.close(()=>{void Promise.resolve(runtime.flushIncidents()).catch(()=>{}).finally(()=>process.exit(0))});server.closeAllConnections()});
 runtime.ready.then(ready=>{
  clearInterval(warmingWatchdog);
  if(closing)return;
  ready.startPush?.();
  console.log(JSON.stringify({state:ready.state,port:server.address().port,targetNode:targetNode(process.versions.node),publicRegistrationEnabled:ready.publicRegistrationEnabled===true}));
 },error=>{
  clearInterval(warmingWatchdog);
  // Assembly failure keeps the old fail-closed semantics: log the safe
  // reason and exit so the platform restarts/rolls back instead of serving
  // a landing page with a permanently unavailable API.
  console.error(JSON.stringify({state:'closed',started:false,reason:'runtime-preflight-denied',phase:'runtime',detail:safeStartupFailure(error)}));
  if(closing)return;
  closing=true;server.close(()=>process.exit(1));server.closeAllConnections();
  setTimeout(()=>process.exit(1),2000).unref();
 });
}catch(error){console.error(JSON.stringify({state:'closed',started:false,reason:'runtime-preflight-denied',phase,detail:safeStartupFailure(error)}));process.exit(1)}

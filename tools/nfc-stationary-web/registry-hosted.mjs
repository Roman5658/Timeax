import {createCardKeyVault,createScopedCardLoader} from './card-key-vault.mjs';
import {createStationaryAgencyHandler,matchesStationaryAgencyPath} from './registry-http.mjs';

const settingsSig='timeax_api.stationary_site_settings(text,uuid,text,uuid,uuid,text,jsonb)';
const pairSig='timeax_api.stationary_site_pair(text,uuid,text,uuid,uuid,text,jsonb)';
const readSig='timeax_api.stationary_active_envelope(text)';
const statement=name=>'SELECT timeax_api.'+name+'($1::text,$2::uuid,$3::text,$4::uuid,$5::uuid,$6::text,$7::jsonb) AS result';
const readStatement='SELECT timeax_api.stationary_active_envelope($1::text) AS result';
const password=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{43,128}$/.test(v);
const sha=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
function readVault(raw){
 if(typeof raw!=='string'||raw.length>600)throw Error('Missing NFC vault');
 const v=JSON.parse(raw);
 if(!Array.isArray(v?.keys)||v.keys.some(k=>typeof k?.key!=='string'||!/^[a-f0-9]{64}$/.test(k.key)))throw Error();
 return createCardKeyVault({currentKeyId:v.currentKeyId,keys:v.keys.map(k=>({id:k.id,key:Buffer.from(k.key,'hex')}))});
}
async function one(lane,sql,params){
 const r=await lane.query(sql,params);
 if(r?.rows?.length!==1||!Object.hasOwn(r.rows[0],'result'))throw Error('Invalid stationary registry result');
 return r.rows[0].result;
}
export async function assembleStationaryRegistry({origin,issuer,scoped,host,ca,env,usedPasswords=[],now=Date.now}){
 if(origin!=='https://timeax.pl'||env?.TIMEAX_NFC_SELF_SERVICE!=='agency-stationary-v1'||
   env?.TIMEAX_NFC_CALENDAR_MODE!=='verified-card-direct-calendar-v1')return null;
 const settingsSQL=statement('stationary_site_settings'),pairSQL=statement('stationary_site_pair');
 const def=[
  ['timeax_stationary_settings_login',settingsSig,settingsSQL,env.TIMEAX_STATIONARY_SETTINGS_DB,env.TIMEAX_STATIONARY_SETTINGS_SHA256],
  ['timeax_stationary_pair_login',pairSig,pairSQL,env.TIMEAX_STATIONARY_PAIR_DB,env.TIMEAX_STATIONARY_PAIR_SHA256],
  ['timeax_stationary_read_login',readSig,readStatement,env.TIMEAX_STATIONARY_READ_DB,env.TIMEAX_STATIONARY_READ_SHA256],
 ];
 const secrets=def.map(x=>x[3]);
 if(new Set(secrets).size!==3||def.some(d=>!password(d[3])||usedPasswords.includes(d[3])||!sha(d[4])))return null;
 try{
  const vault=readVault(env.TIMEAX_STATIONARY_CARD_VAULT);
  const lanes=def.map(([role,signature,sql,credential,sha256])=>scoped({host,ca,role,password:credential,namespace:'timeax_api',
   functions:[{signature,owner:'timeax_stationary_registry_owner',sha256}],statements:[sql]}));
  await Promise.all(lanes.map(lane=>lane.preflight()));
  const [settingsLane,pairLane,readLane]=lanes;
  const args=(actor,scope,action,body)=>[actor.issuer,actor.subject,actor.sessionDigest,scope.organizationId,scope.worksiteId,action,JSON.stringify(body)];
  const pair=(actor,scope,action,body)=>one(pairLane,pairSQL,args(actor,scope,action,body));
  const store={
   settings:(actor,scope,action,body)=>one(settingsLane,settingsSQL,args(actor,scope,action,body)),
   begin:(actor,scope,body)=>pair(actor,scope,'prepare',body),
   readPending:(actor,scope,tokenDigest)=>pair(actor,scope,'pending',{tokenDigest}),
   resume:(actor,scope,tokenDigest)=>pair(actor,scope,'pending',{tokenDigest,resume:true}),
   verifyCounter:(actor,scope,tokenDigest,counter)=>pair(actor,scope,'evidence',{tokenDigest,counter}),
   loadActiveBinding:binding=>one(readLane,readStatement,[binding]),
  };
  return Object.freeze({loadCard:createScopedCardLoader({store,vault}),
   createHandler:resolveManagedSession=>({matches:matchesStationaryAgencyPath,
    handle:createStationaryAgencyHandler({origin,issuer,store,vault,resolveManagedSession,now})})});
 }catch{return null;}
}

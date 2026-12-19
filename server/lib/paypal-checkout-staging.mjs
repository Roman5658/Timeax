import {checkoutIsolation} from './paypal-checkout-isolation.mjs';
import {CHECKOUT_ROLE,CHECKOUT_RPC,CHECKOUT_SQL,createCheckoutJournal,createFirstPurchaseHandler} from './paypal-first-purchase.mjs';
import {createPayPalCheckoutProvider} from './paypal-checkout-provider.mjs';

const UUID=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;

/**
 * An isolated app may enable a small explicit fixture cohort. There is deliberately
 * no live mode here and a staging DB is required by the operator. Saving seller
 * text in the admin UI never routes money: the operator must separately select
 * the verified revision. Keep both revisions' credentials for in-flight orders.
 */
export function configuredSandboxPaymentMerchants(env){
 if(env.TIMEAX_FIRST_PURCHASE_MODE!=='isolated-sandbox-v1'||env.TIMEAX_FIRST_PURCHASE_ROUTING!=='sandbox-db-v1')return null;
 const revisions=(env.TIMEAX_FIRST_PURCHASE_SELLER_REVISIONS??'').split(',');
 if(!revisions.length||revisions.length>10||new Set(revisions).size!==revisions.length)return null;
 const entries=revisions.map(revision=>{
  const prefix='TIMEAX_SANDBOX_SELLER_'+revision+'_',merchant=env[prefix+'MERCHANT'];
  return /^[1-9][0-9]{0,7}$/.test(revision)&&/^[A-Z0-9]{8,32}$/.test(merchant??'')&&
   ['CLIENT_ID','CLIENT_SECRET'].every(key=>/^[A-Za-z0-9_-]{12,200}$/.test(env[prefix+key]??''))
    ?[Number(revision),merchant]:null;
 });
 return entries.every(Boolean)?new Map(entries):null;
}
export function assembleStagingCheckout({env,config,scoped,workspaces,fetchImpl,now}){
 const isolation=checkoutIsolation(config);
 if(!isolation)return null;
 const db=env.TIMEAX_FIRST_PURCHASE_DB,sha=env.TIMEAX_FIRST_PURCHASE_RPC_SHA256;
 if(env.TIMEAX_FIRST_PURCHASE_MODE!=='isolated-sandbox-v1'||!workspaces||
   !config.webSessions?.persistent||!/^[-_A-Za-z0-9]{43,128}$/.test(db??'')||!/^[a-f0-9]{64}$/.test(sha??'')||
   !Object.entries(env).every(([key,value])=>key==='TIMEAX_FIRST_PURCHASE_DB'||db!==value)||
   [config.password,config.agencyOnboardingPassword,config.workspaceReadPassword,config.webSessions.password,config.accountAdmin?.password].includes(db))return null;
 const cohort=(env.TIMEAX_FIRST_PURCHASE_FIXTURES??'').split(',');
 const active=env.TIMEAX_FIRST_PURCHASE_ACTIVE_SELLER;
 const useSandboxRouting=env.TIMEAX_FIRST_PURCHASE_ROUTING==='sandbox-db-v1';
 if(useSandboxRouting&&!configuredSandboxPaymentMerchants(env))return null;
 const revisions=(env.TIMEAX_FIRST_PURCHASE_SELLER_REVISIONS??'').split(',');
 if(!cohort.length||cohort.length>10||cohort.some(x=>!UUID.test(x))||(!useSandboxRouting&&!revisions.includes(active))||
  new Set(revisions).size!==revisions.length||revisions.length>10||revisions.some(x=>!/^[1-9][0-9]{0,7}$/.test(x)))return null;
 try{
  const providers=new Map(revisions.map(key=>{
   const merchant=env['TIMEAX_SANDBOX_SELLER_'+key+'_MERCHANT'];
   const provider=createPayPalCheckoutProvider({mode:'sandbox',merchant,returnOrigin:config.origin,fetcher:fetchImpl,
    clientId:env['TIMEAX_SANDBOX_SELLER_'+key+'_CLIENT_ID'],clientSecret:env['TIMEAX_SANDBOX_SELLER_'+key+'_CLIENT_SECRET']});
   return [Number(key),{merchant,provider}];
  }));
  const lane=scoped({host:config.host,ca:config.ca,projectRef:isolation.projectRef,role:CHECKOUT_ROLE,password:db,namespace:'timeax_api',
   functions:[{signature:CHECKOUT_RPC,owner:'postgres',sha256:sha}],statements:[CHECKOUT_SQL]});
  return resolveSession=>createFirstPurchaseHandler({
   mode:'sandbox',origin:config.origin,now,useSandboxRouting,resolveSession,journal:createCheckoutJournal(lane),
   async authorizePayer(session,id){
    if(!cohort.includes(id))return null;
    const value=await workspaces.get(session,id);
    if(value?.organization?.id!==id)return null;
    const kind=value.organization.kind;
    if((kind==='agency'&&value.membership?.role==='agency_admin')||(kind==='factory'&&value.membership?.role==='factory_admin'))return {id,kind};
    return null;
   },
   currentSeller:async()=>useSandboxRouting?null:{revision:Number(active),merchant:providers.get(Number(active)).merchant},
   providerFor:async(revision,merchant,mode)=>{
    const value=providers.get(revision);
    return mode==='sandbox'&&value?.merchant===merchant?value.provider:null;
   }
  });
 }catch{return null;}
}

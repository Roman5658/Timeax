import {useEffect,useRef,useState} from 'react';
import {useNavigate} from 'react-router-dom';
import {useTranslation} from 'react-i18next';
import {LegalLink} from '../components/PublicExperience';
import {factoryCall,parseSetupContext} from './factory-enrollment';
import {resolveFactoryClaim} from './factory-claim';
import {independenceCall} from './factory-independence';
import {WorkerTermsGate} from './WorkerTermsGate';

const copy={
 pl:{title:'Zaproszenia imienne',empty:'Nie ma aktywnego zaproszenia dla tego adresu e-mail.',effect:'Po zaakceptowaniu otworzysz swój panel pracownika w tym zakładzie.',accept:'Dołącz do zakładu',retry:'Sprawdź ponownie',error:'Nie udało się potwierdzić zaproszenia. Sprawdź adres logowania i spróbuj ponownie.',start:'Przydział od'},
 ru:{title:'Именные приглашения',empty:'Для этого адреса электронной почты нет активных приглашений.',effect:'После принятия откроется твой кабинет работника этого завода.',accept:'Присоединиться к заводу',retry:'Проверить ещё раз',error:'Не удалось подтвердить приглашение. Проверь адрес входа и попробуй снова.',start:'Назначение с'},
 uk:{title:'Іменні запрошення',empty:'Для цієї адреси електронної пошти немає активних запрошень.',effect:'Після прийняття відкриється твій кабінет працівника цього заводу.',accept:'Приєднатися до заводу',retry:'Перевірити ще раз',error:'Не вдалося підтвердити запрошення. Перевір адресу входу й спробуй знову.',start:'Призначення від'},
 en:{title:'Invitations for this email',empty:'There is no active invitation for this email address.',effect:'Accept to open your worker workspace at this factory.',accept:'Join the factory',retry:'Check again',error:'Could not confirm the invitation. Check your sign-in email and try again.',start:'Assignment starts'},
} as const;
const entryLead={
 pl:'Zaloguj się adresem e-mail podanym zakładowi. Po zalogowaniu możesz też wpisać osobny kod zaproszenia.',
 ru:'Войди с адресом почты, который ты дал заводу. После входа также можно ввести отдельный код приглашения.',
 uk:'Увійди з адресою, яку ти надав заводу. Після входу також можна ввести окремий код запрошення.',
 en:'Sign in with the email you gave the factory. You can also enter a separate invitation code after signing in.',
} as const;
export function factoryNamedInviteEntryLead(lang:string){
 return entryLead[lang.split('-')[0] as keyof typeof entryLead]??entryLead.en;
}
type Offer={id:string;organizationId:string;organizationName:string;worksiteId:string;worksiteName:string;firstName:string;lastName:string;startsAt:string;expiresAt:string};
const uid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(x);
function parseOffers(v:unknown){
 const items=(v as {items?:unknown})?.items;
 if(!Array.isArray(items)||items.length>30||!items.every(x=>x&&uid(x.id)&&uid(x.organizationId)&&uid(x.worksiteId)&&
   [x.organizationName,x.worksiteName,x.firstName,x.lastName].every(y=>typeof y==='string'&&y.trim().length>0&&y.length<=250)&&
   [x.startsAt,x.expiresAt].every(y=>typeof y==='string'&&Number.isFinite(Date.parse(y))))||
   new Set(items.map(x=>x?.id)).size!==items.length)throw Error('unavailable');
 return items as Offer[];
}
export function FactoryNamedInviteAcceptance({revision=0}:{revision?:number}){
 const {i18n}=useTranslation(),lang=i18n.resolvedLanguage??i18n.language;
 const c=copy[lang.split('-')[0] as keyof typeof copy]??copy.en,navigate=useNavigate();
 const [offers,setOffers]=useState<Offer[]|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(false),[refresh,reload]=useState(0);
 const writing=useRef<AbortController|null>(null);
 useEffect(()=>()=>writing.current?.abort(),[]);
 useEffect(()=>{
  const a=new AbortController();setOffers(null);setError(false);
  void independenceCall('self-named-worker-invites',{},a.signal).then(parseOffers).then(rows=>{
   if(!a.signal.aborted)setOffers(rows)
  }).catch(()=>{}); // Pre-release/older DB: leave the working code form intact.
  return()=>a.abort();
 },[revision,refresh]);
 async function accept(o:Offer){
  if(writing.current)return;
  const a=new AbortController();writing.current=a;setBusy(true);setError(false);
  try{
   const grant=await independenceCall('claim-named-worker',{invitationId:o.id,confirmed:true},a.signal) as {organizationId?:string;membershipId?:string;worksiteId?:string};
   if(grant.organizationId!==o.organizationId||grant.worksiteId!==o.worksiteId||!uid(grant.membershipId))throw Error('unavailable');
   const scope=parseSetupContext(await factoryCall('context',undefined,a.signal));
   const path=resolveFactoryClaim(grant,scope,'worker')??
    (Date.parse(o.startsAt)>Date.now()&&scope.memberships.some(m=>m.id===grant.membershipId&&m.kind==='factory'&&m.role==='worker'&&m.organizationId===o.organizationId)
     ?'/workspace/'+o.organizationId:null);
   if(!path)throw Error('unavailable');
   if(!a.signal.aborted)navigate(path,{replace:true,state:{offerWorkerPassword:true}});
  }catch{if(!a.signal.aborted)setError(true)}
  finally{if(writing.current===a){writing.current=null;setBusy(false)}}
 }
 if(offers===null)return null;
 return <section className="notice-box" aria-busy={busy}>
  <h3>{c.title}</h3>
  {!offers.length?<p>{c.empty} <button type="button" className="button button--outline" onClick={()=>reload(v=>v+1)}>{c.retry}</button></p>:
   <WorkerTermsGate onSessionExpired={()=>reload(v=>v+1)}>
    {offers.map(o=><article key={o.id} className="notice-box">
      <strong>{o.organizationName} · {o.worksiteName}</strong>
      <p>{o.firstName} {o.lastName}. {c.start} {new Intl.DateTimeFormat(lang,{timeZone:'Europe/Warsaw',dateStyle:'medium'}).format(new Date(o.startsAt))}.</p>
      <p>{c.effect} <LegalLink kind="privacy" to="/privacy#privacy-responsibility"/></p>
      <button type="button" className="button button--primary" disabled={busy} onClick={()=>void accept(o)}>{c.accept}</button>
    </article>)}
    {error&&<p role="alert">{c.error}</p>}
   </WorkerTermsGate>}
 </section>;
}

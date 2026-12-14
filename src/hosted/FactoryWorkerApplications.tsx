import {boundLocationApplications,locationDirectory,sendLocationApplication} from './CompanyLocations';
import {useEffect,useId,useRef,useState} from 'react';
import {Link} from 'react-router-dom';
import {useTranslation} from 'react-i18next';
import {factoryCall,parseSetupContext} from './factory-enrollment';

const words={
 pl:{agency:'Agencja',factory:'Zakład pracy',search:'Szukaj po NIP',notFound:'Nie znaleziono zakładu w katalogu Timeax. Sprawdź NIP lub zapytaj zakład, czy jest widoczny w katalogu.',first:'Imię',last:'Nazwisko',send:'Wyślij wniosek',sharing:'Imię i nazwisko zobaczy tylko wybrany zakład. Dostęp uzyskasz po jego akceptacji.',pending:'Czeka na akceptację zakładu',approved:'Zakład zaakceptował wniosek',rejected:'Zakład odrzucił wniosek',open:'Przejdź do zakładu',refresh:'Sprawdź status',queue:'Wnioski pracowników własnych',empty:'Nie ma nowych wniosków.',choose:'Wybierz miejsce pracy',approve:'Zatwierdź',reject:'Odrzuć',confirmReject:'Odrzucić ten wniosek?',error:'Nie udało się wykonać tej czynności. Odśwież i spróbuj ponownie.',checking:'Wczytywanie…'},
 ru:{agency:'Агентство',factory:'Завод',search:'Найти по NIP',notFound:'Завод не найден в каталоге Timeax. Проверьте NIP или уточните у завода, включена ли видимость в каталоге.',first:'Имя',last:'Фамилия',send:'Отправить заявку',sharing:'Имя и фамилию увидит только выбранный завод. Доступ появится после подтверждения.',pending:'Заявка на рассмотрении у завода',approved:'Завод подтвердил заявку',rejected:'Завод отклонил заявку',open:'Открыть кабинет',refresh:'Проверить статус',queue:'Заявки собственных работников',empty:'Новых заявок нет.',choose:'Выберите площадку',approve:'Подтвердить',reject:'Отклонить',confirmReject:'Отклонить заявку?',error:'Не удалось выполнить действие. Обновите страницу и попробуйте ещё раз.',checking:'Загрузка…'},
 uk:{agency:'Агентство',factory:'Підприємство',search:'Знайти за NIP',notFound:'Підприємство не знайдено в каталозі Timeax. Перевірте NIP або уточніть, чи підприємство доступне в каталозі.',first:'Ім’я',last:'Прізвище',send:'Надіслати заявку',sharing:'Ім’я та прізвище побачить лише вибране підприємство. Доступ з’явиться після підтвердження.',pending:'Заявку розглядає підприємство',approved:'Підприємство підтвердило заявку',rejected:'Підприємство відхилило заявку',open:'Відкрити кабінет',refresh:'Перевірити статус',queue:'Заявки власних працівників',empty:'Нових заявок немає.',choose:'Виберіть місце роботи',approve:'Підтвердити',reject:'Відхилити',confirmReject:'Відхилити заявку?',error:'Не вдалося виконати дію. Оновіть сторінку та спробуйте ще раз.',checking:'Завантаження…'},
 en:{agency:'Agency',factory:'Factory',search:'Find by NIP',notFound:'No factory found in the Timeax directory. Check the NIP or ask the factory if its listing is visible.',first:'First name',last:'Last name',send:'Send application',sharing:'Only the selected factory sees your name. Access starts after its approval.',pending:'Waiting for the factory to approve',approved:'Factory approved your application',rejected:'Factory rejected your application',open:'Open workspace',refresh:'Check status',queue:'Direct worker applications',empty:'There are no new applications.',choose:'Choose the worksite',approve:'Approve',reject:'Reject',confirmReject:'Reject this application?',error:'Could not complete the action. Refresh and try again.',checking:'Loading…'},
};
export const directFactoryWords=(language:string)=>words[language.split('-')[0] as keyof typeof words]??words.en;
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(x);
type Candidate={id:string;name:string;address:string;worksiteId?:string};
type ApplicantStatus={id:string;factoryId:string;factoryName:string;state:'pending'|'approved'|'rejected';active:boolean};
type FactoryCandidate={id:string;firstName:string;lastName:string;createdAt:string};
type Site={id:string;name:string};
type Choice='approve'|'reject';
export async function factoryApplicationAvailable(signal:AbortSignal){
 return parseSetupContext(await factoryCall('context',undefined,signal)).factoryWorkerApplications===true;
}
function nipCheck(raw:string){
 const nip=raw.replace(/[\s-]/g,'');
 return /^\d{10}$/.test(nip)&&! /^(\d)\1{9}$/.test(nip)&&[6,5,7,2,3,4,5,6,7].reduce((s,w,i)=>s+w*Number(nip[i]),0)%11===Number(nip[9])?nip:'';
}
export function WorkerFactoryApplication({onSessionExpired,locations=false}:{onSessionExpired:()=>void;locations?:boolean}){
 const {i18n}=useTranslation(),c=directFactoryWords(i18n.language),nipId=useId();
 const [nip,setNip]=useState(''),[name1,N1]=useState(''),[name2,N2]=useState(''),[candidates,setCandidates]=useState<Candidate[]>();
 const [selected,S]=useState<string>(),[history,H]=useState<ApplicantStatus[]>(),[revision,R]=useState(0),[busy,B]=useState(false),[error,E]=useState(false);
 const lock=useRef(false),latest=useRef(onSessionExpired);latest.current=onSessionExpired;
 const normalized=nipCheck(nip);
 useEffect(()=>{
  const ctrl=new AbortController();
  void factoryCall('worker-factory-status',{},ctrl.signal).then(result=>{
   const rows=(result as {applications?:ApplicantStatus[]})?.applications;
   if(!Array.isArray(rows)||rows.length>30||rows.some(r=>!uuid(r?.id)||!uuid(r.factoryId)||typeof r.factoryName!=='string'||!['pending','approved','rejected'].includes(r.state)||typeof r.active!=='boolean'))throw Error();
   if(!ctrl.signal.aborted)H(rows);
  }).catch(e=>{if(!ctrl.signal.aborted){if(e?.message==='login')latest.current();else E(true)}});
  return()=>ctrl.abort();
 },[revision]);
 async function act(fn:()=>Promise<void>){
  if(lock.current)return;lock.current=true;B(true);E(false);
  try{await fn()}catch(e){if(e instanceof Error&&e.message==='login')latest.current();else E(true)}finally{lock.current=false;B(false)}
 }
 return <section aria-busy={busy}>
  {history?.map(a=><article className="notice-box" key={a.id}><strong>{a.factoryName}</strong>
   <p>{c[a.state]}</p>{a.active&&<Link className="button button--primary" to={'/workspace/'+a.factoryId}>{c.open}</Link>}
  </article>)}
  <button type="button" className="button button--outline" disabled={busy} onClick={()=>{E(false);R(n=>n+1)}}>{c.refresh}</button>
  <form className="auth-form" onSubmit={e=>{e.preventDefault();if(!normalized)return;
   void act(async()=>{S(undefined);setCandidates(undefined);
    const [raw,branches]=await Promise.all([factoryCall('worker-factory-search',{nip:normalized}) as Promise<{matches?:Candidate[]}>,
     locations?locationDirectory('factory',normalized):Promise.resolve([])]);
    if(!Array.isArray(raw?.matches)||raw.matches.length>10||raw.matches.some(x=>!uuid(x?.id)||typeof x.name!=='string'||typeof x.address!=='string'))throw Error();
    const candidates=[...raw.matches,...branches];setCandidates(candidates);if(candidates.length===1)S(candidates[0].id);
   });
  }}><label className="field-label" htmlFor={nipId}>NIP<input id={nipId} value={nip} inputMode="numeric" autoComplete="off" maxLength={24} disabled={busy} onChange={e=>{setNip(e.target.value);setCandidates(undefined);S(undefined);E(false)}} required/></label>
   <button className="button button--primary" disabled={busy||!normalized}>{c.search}</button>
  </form>
  {candidates?.length===0&&<p role="status">{c.notFound}</p>}
  {candidates?.length? <form className="auth-form" onSubmit={e=>{e.preventDefault();if(!normalized||!selected||!candidates.some(x=>x.id===selected))return;
   void act(async()=>{const candidate=candidates.find(x=>x.id===selected),names={firstName:name1.trim(),lastName:name2.trim()};
    const r=candidate?.worksiteId
     ?await sendLocationApplication({nip:normalized,organizationId:selected,worksiteId:candidate.worksiteId,...names})
     :await factoryCall('worker-factory-apply',{nip:normalized,factoryId:selected,...names}) as {id?:string;state?:string};
    if(!uuid(r?.id)||r.state!=='pending')throw Error();setCandidates(undefined);S(undefined);R(n=>n+1)});
  }}>
   {candidates.map(x=><label key={x.id} className="notice-box"><input type="radio" name={nipId+'-factory'} checked={x.id===selected} disabled={busy} onChange={()=>S(x.id)} /> {x.name}<br/>{x.address}</label>)}
   <p className="muted-copy">{c.sharing}</p>
   <label className="field-label">{c.first}<input autoComplete="given-name" maxLength={80} required value={name1} disabled={busy} onChange={e=>N1(e.target.value)}/></label>
   <label className="field-label">{c.last}<input autoComplete="family-name" maxLength={80} required value={name2} disabled={busy} onChange={e=>N2(e.target.value)}/></label>
   <button className="button button--primary" disabled={busy||!selected||!name1.trim()||!name2.trim()}>{c.send}</button>
  </form>:null}
  {error&&<p role="alert">{c.error}</p>}
 </section>;
}
export function FactoryWorkerApplications({organizationId,sites,revision=0,onDecided,onCount,locations=false}:{organizationId:string;sites:Site[];revision?:number;locations?:boolean;onDecided?:()=>void;onCount?:(count:number)=>void}){
 const {i18n}=useTranslation(),c=directFactoryWords(i18n.language);
 const [data,setData]=useState<{organizationId:string;applications:FactoryCandidate[]}>(),[retry,R]=useState(0),[error,E]=useState(false);
 const [busy,B]=useState(false),[selections,S]=useState<Record<string,string>>({}),[reject,J]=useState<string>();
 const [bound,setBound]=useState(new Map<string,{id:string;address:string}>());
 const locking=useRef(false),count=useRef(onCount);count.current=onCount;
 useEffect(()=>{
  const ctrl=new AbortController();E(false);setData(undefined);
  void Promise.all([factoryCall('factory-worker-applications',{organizationId},ctrl.signal),locations?boundLocationApplications(organizationId,ctrl.signal):new Map<string,{id:string;address:string}>()]).then(([result,selected])=>{
   const value=result as {organizationId?:string;applications?:FactoryCandidate[]};
   if(value?.organizationId!==organizationId||!Array.isArray(value.applications)||value.applications.length>50||
      value.applications.some(a=>!uuid(a?.id)||typeof a.firstName!=='string'||typeof a.lastName!=='string'||!Number.isFinite(Date.parse(a.createdAt))))throw Error();
   if(!ctrl.signal.aborted){setBound(selected);setData({organizationId,applications:value.applications});count.current?.(value.applications.length)}
  }).catch(()=>{if(!ctrl.signal.aborted)E(true)});
  return()=>ctrl.abort();
 },[organizationId,revision,retry,locations]);
 const rows=data?.organizationId===organizationId?data.applications:undefined;
 async function decide(id:string,decision:Choice,site:string|null){
  if(locking.current||!rows?.some(a=>a.id===id)||decision==='approve'&&!sites.some(x=>x.id===site))return;
  locking.current=true;B(true);E(false);
  try{
   const r=await factoryCall('factory-worker-decide',{organizationId,id,decision,worksiteId:site,confirmed:true}) as {id?:string;state?:string};
   if(r?.id!==id||r.state!==(decision==='approve'?'approved':'rejected'))throw Error();
   J(undefined);R(n=>n+1);onDecided?.();
  }catch{E(true)}finally{locking.current=false;B(false)}
 }
 return <section aria-busy={busy}>
  <h2>{c.queue}</h2>
  {!rows&&!error&&<p role="status">{c.checking}</p>}
  {rows?.length===0&&<p role="status">{c.empty}</p>}
  {error&&<p role="alert">{c.error} <button type="button" className="button button--outline" disabled={busy} onClick={()=>R(n=>n+1)}>{c.refresh}</button></p>}
  {rows?.map(a=>{
   const selected=bound.get(a.id),site=selected?.id??selections[a.id]??(sites.length===1?sites[0].id:'');
   return <article className="notice-box" key={a.id}>
    <strong>{a.firstName} {a.lastName}</strong>
    {reject===a.id?<div><p>{c.confirmReject}</p><button className="button button--outline" type="button" disabled={busy} onClick={()=>void decide(a.id,'reject',null)}>{c.reject}</button>
     <button className="button button--outline" type="button" disabled={busy} onClick={()=>J(undefined)}>×</button></div>:<>
     {selected?<p>{selected.address}</p>:<label className="field-label">{c.choose}<select value={site} disabled={busy} onChange={e=>S(v=>({...v,[a.id]:e.target.value}))}>
      <option value="">{c.choose}</option>{sites.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
     </select></label>}
     <button className="button button--primary" type="button" disabled={busy||!site} onClick={()=>void decide(a.id,'approve',site)}>{c.approve}</button>
     <button className="button button--outline" type="button" disabled={busy} onClick={()=>J(a.id)}>{c.reject}</button>
    </>}
   </article>;
  })}
 </section>;
}

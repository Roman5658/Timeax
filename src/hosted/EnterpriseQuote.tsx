import {useEffect,useId,useRef,useState} from 'react';
import {HostedSupportContent} from './HostedSupportPage';
import {formatPln,parseGross} from '../modules/subscriptions/domain/package-pricing';
import {quoteCopy} from './quote-copy';
import {SubscriptionCheckoutPreview} from './SubscriptionCheckoutPreview';

type Quote={organizationId:string;revision:number;stage:'requested'|'offered'|'accepted'|null;seats:number|null;gross:number|null};
type OwnerQuote=Quote&{name:string};
type Inbox={pending:number;requests:OwnerQuote[]};
function parseQuote(v:unknown,org?:string):Quote{
 const q=v as Quote|null;
 if(!q||typeof q.organizationId!=='string'||org!==undefined&&q.organizationId!==org||!Number.isInteger(q.revision)||q.revision<0||
   ![null,'requested','offered','accepted'].includes(q.stage)||
   (q.stage===null?q.seats!==null||q.revision!==0:typeof q.seats!=='number'||!Number.isInteger(q.seats)||q.seats<1001||q.seats>1000000||q.revision<1)||
   (q.stage==='offered'||q.stage==='accepted'?typeof q.gross!=='number'||!Number.isInteger(q.gross)||q.gross<100||q.gross>100000000:q.gross!==null))throw Error('invalid');
 return q;
}
async function requestQuote(org:string,signal:AbortSignal,body?:object){
 const r=await fetch('/api/enterprise-quote/'+encodeURIComponent(org),{signal,credentials:'same-origin',cache:'no-store',redirect:'error',
   ...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
 if(!r.ok)throw Error(r.status===503?'off':'failed');
 return parseQuote(await r.json(),org);
}
const inquiryLabels={
 pl:{title:'Pakiet indywidualny',size:'Od 1 001 pracowników',open:'Poproś o ofertę',send:'Wyślij zapytanie do Timeax',update:'Zaktualizuj zapytanie',sent:'Zapytanie wysłane do Timeax',loading:'Wczytuję…'},
 ru:{title:'Индивидуальный тариф',size:'От 1 001 работника',open:'Запросить предложение',send:'Отправить запрос в Timeax',update:'Обновить запрос',sent:'Запрос отправлен в Timeax',loading:'Загружаем…'},
 uk:{title:'Індивідуальний тариф',size:'Від 1 001 працівника',open:'Запросити пропозицію',send:'Надіслати запит у Timeax',update:'Оновити запит',sent:'Запит надіслано в Timeax',loading:'Завантажуємо…'},
 en:{title:'Custom plan',size:'From 1,001 workers',open:'Request a quote',send:'Send request to Timeax',update:'Update request',sent:'Request sent to Timeax',loading:'Loading…'}
};
export function EnterpriseQuote({organizationId,kind,lang}:{organizationId:string;kind:'agency'|'factory';lang:string}){
 const c=quoteCopy(lang),words=inquiryLabels[lang as keyof typeof inquiryLabels]??inquiryLabels.en;
 const id=useId(),[snapshot,setSnapshot]=useState<Quote>(),[error,setError]=useState<'off'|'failed'|null>(null);
 const [seats,setSeats]=useState(''),[busy,setBusy]=useState(false),[review,setReview]=useState(false),[load,reload]=useState(0);
 const [opened,setOpened]=useState(false),[sent,setSent]=useState(false),[fallback,showFallback]=useState(false);
 const dialog=useRef<HTMLDialogElement>(null),trigger=useRef<HTMLButtonElement>(null),contactTrigger=useRef<HTMLButtonElement>(null);
 const acRef=useRef<AbortController|null>(null);
 const close=()=>{if(!acRef.current)dialog.current?.close()};
 useEffect(()=>{
  if(!opened)return;
  const ac=new AbortController();setSnapshot(undefined);setError(null);setBusy(true);setReview(false);setSent(false);showFallback(false);
  void requestQuote(organizationId,AbortSignal.any([ac.signal,AbortSignal.timeout(10000)])).then(p=>{
   if(!ac.signal.aborted){setSnapshot(p);if(p.seats!==null)setSeats(String(p.seats))}
  }).catch(e=>{if(!ac.signal.aborted)setError(e.message==='off'?'off':'failed')})
   .finally(()=>{if(!ac.signal.aborted)setBusy(false)});
  return()=>{ac.abort();acRef.current?.abort();acRef.current=null};
 },[organizationId,load,opened]);
 const count=Number(seats),validCount=/^\d{4,7}$/.test(seats)&&count>=1001&&count<=1000000;
 async function send(action:'request'|'accept'){
  if(!snapshot||busy||acRef.current||(action==='request'&&(!validCount||count===snapshot.seats)))return;
  const ac=new AbortController();acRef.current=ac;setBusy(true);setError(null);setSent(false);
  try{
   const next=await requestQuote(organizationId,AbortSignal.any([ac.signal,AbortSignal.timeout(12000)]),
    {action,revision:snapshot.revision,...(action==='request'?{seats:count}:{})});
   if(next.revision<=snapshot.revision||(action==='request'?next.stage!=='requested'||next.seats!==count:
    next.stage!=='accepted'||next.seats!==snapshot.seats||next.gross!==snapshot.gross))throw Error('failed');
   if(!ac.signal.aborted){setSnapshot(next);setReview(false);setSent(action==='request')}
  }catch{if(!ac.signal.aborted)setError('failed')}
  finally{if(acRef.current===ac){acRef.current=null;setBusy(false)}}
 }
 return <section className="timeax-enterprise-card" aria-labelledby={id}>
  <div><h3 id={id}>{words.title}</h3><span>{words.size}</span>
   {snapshot?.stage&&<small>{c[snapshot.stage==='requested'?'pending':snapshot.stage]}</small>}</div>
  <button type="button" className="button button--outline" ref={trigger} aria-haspopup="dialog" aria-controls={id+'-inquiry'}
   onClick={()=>{const el=dialog.current;if(el&&!el.open){el.showModal();setOpened(true)}}}>{snapshot?.stage==='offered'||snapshot?.stage==='accepted'?c.review:words.open}</button>
  <dialog id={id+'-inquiry'} ref={dialog} className="timeax-subscription-dialog timeax-enterprise-dialog" aria-labelledby={id+'-heading'}
   onCancel={e=>{if(e.target===e.currentTarget){e.preventDefault();e.stopPropagation();close()}}}
   onClick={e=>{if(e.target===e.currentTarget){e.stopPropagation();close()}}}
   onClose={e=>{if(e.target===e.currentTarget){e.stopPropagation();setOpened(false);trigger.current?.focus({preventScroll:true})}}}>
   <div className="timeax-subscription-sheet" aria-busy={busy}>
    <header className="timeax-order-header">
     <h2 id={id+'-heading'}>{fallback?c.contactForQuote:words.title}</h2>
     <button type="button" className="button button--outline button--small" disabled={!!acRef.current}
      onClick={()=>{if(fallback){showFallback(false);requestAnimationFrame(()=>contactTrigger.current?.focus())}else close()}}>{c.contactBack}</button>
    </header>
    {opened&&(fallback?<HostedSupportContent context="quote"/>:<>
     {busy&&!snapshot&&<p role="status">{words.loading}</p>}
     {error&&<div role="alert">
      <p>{error==='off'?c.off:c.failed}</p>
      <div className="form-actions"><button type="button" className="button button--outline button--small" disabled={busy} onClick={()=>reload(v=>v+1)}>{c.refresh}</button>
       {error==='off'&&<button type="button" className="button button--outline button--small" ref={contactTrigger} onClick={()=>showFallback(true)}>{c.contactForQuote}</button>}
      </div>
     </div>}
     {sent&&<p role="status">{words.sent}</p>}
     {!sent&&snapshot?.stage&&<p role="status"><strong>{c[snapshot.stage==='requested'?'pending':snapshot.stage]}</strong></p>}
     {snapshot&&!error&&(snapshot.stage===null||snapshot.stage==='requested')&&
      <form className="auth-form" onSubmit={e=>{e.preventDefault();void send('request')}}>
       <label className="field-label">{c.workers}<input autoFocus type="number" inputMode="numeric" min={1001} max={1000000} step={1} required value={seats}
        disabled={busy} onChange={e=>{setSeats(e.target.value);setSent(false)}}/></label>
       <button type="submit" className="button button--primary" disabled={busy||!validCount||count===snapshot.seats}>{snapshot.stage==='requested'?words.update:words.send}</button>
      </form>}
     {snapshot&&snapshot.gross!==null&&snapshot.seats!==null&&<>
      <p>{c.workers}: {new Intl.NumberFormat(lang).format(snapshot.seats)} · <strong>{formatPln(snapshot.gross,lang)}</strong> · {c.terms} · {c.gross}</p>
      {!review&&<button type="button" className="button button--outline" disabled={busy||!!error} onClick={()=>setReview(true)}>{c.review}</button>}
      {review&&<SubscriptionCheckoutPreview key={snapshot.revision} plan={{seats:snapshot.seats,gross:snapshot.gross}} organizationId={organizationId}
       kind={kind} lang={lang} onBack={()=>setReview(false)}
       reviewAction={snapshot.stage==='offered'?{label:c.accept,disabled:busy||!!error,run:()=>void send('accept')}:undefined}/>}
     </>}
    </>)}
   </div>
  </dialog>
 </section>;
}

export function OwnerEnterpriseInbox({lang,run}:{lang:string;run:<T>(body:object,signal?:AbortSignal)=>Promise<T>}){
 const c=quoteCopy(lang),[data,setData]=useState<Inbox>(),[error,setError]=useState(false),[busy,setBusy]=useState(false),[reload,setReload]=useState(0);
 const [amounts,setAmounts]=useState<Record<string,string>>({});
 const active=useRef<AbortController|null>(null);
 useEffect(()=>{
  const ac=new AbortController();setBusy(true);setError(false);
  void run<Inbox>({action:'enterprise-quote-list'},ac.signal).then(v=>{
   if(ac.signal.aborted)return;
   if(!Number.isInteger(v.pending)||!Array.isArray(v.requests))throw Error('invalid');
   for(const r of v.requests){parseQuote(r);if(typeof r.name!=='string')throw Error('invalid')}
   setData(v);
  }).catch(()=>{if(!ac.signal.aborted)setError(true)}).finally(()=>{if(!ac.signal.aborted)setBusy(false)});
  return()=>{ac.abort();active.current?.abort();active.current=null};
 },[run,reload]);
 async function offer(row:OwnerQuote){
  const gross=parseGross(amounts[row.organizationId]??'');
  if(busy||gross===null||active.current)return;
  const ac=new AbortController();active.current=ac;setBusy(true);setError(false);
  try {await run({action:'enterprise-quote-offer',id:row.organizationId,revision:row.revision,gross},ac.signal);
   if(!ac.signal.aborted){setAmounts(v=>({...v,[row.organizationId]:''}));setReload(v=>v+1)}
  }catch{if(!ac.signal.aborted)setError(true)}
  finally{if(active.current===ac){active.current=null;setBusy(false)}}
 }
 return <section className="owner-panel__card" aria-busy={busy}>
  <h2>{c.inbox}</h2>
  {error&&<p role="alert">{c.failed}</p>}
  <button type="button" className="button button--outline" onClick={()=>setReload(v=>v+1)} disabled={busy}>{c.refresh}</button>
  {data&&<p role="status"><strong>{c.received}: {data.pending}</strong></p>}
  {data&&data.requests.length===0&&<p>{c.none}</p>}
  {data?.requests.map(row=><article className="owner-panel__card" key={row.organizationId}>
   <h3>{row.name}</h3>
   <p>{c.id}: <code>{row.organizationId}</code></p>
   <p>{c.workers}: {row.seats} · {c[row.stage==='requested'?'pending':row.stage==='accepted'?'accepted':'offered']}
    {row.gross!==null&&<> · <strong>{formatPln(row.gross,lang)}</strong> · {c.gross}</>}</p>
   {row.stage!=='accepted'&&<form className="auth-form" onSubmit={e=>{e.preventDefault();void offer(row)}}>
    <label className="field-label">{c.offer}<input inputMode="decimal" maxLength={11} value={amounts[row.organizationId]??''}
     onChange={e=>setAmounts(v=>({...v,[row.organizationId]:e.target.value}))}/></label>
    <button className="button button--primary" type="submit" disabled={busy||parseGross(amounts[row.organizationId]??'')===null}>{c.offer}</button>
   </form>}
  </article>)}
 </section>;
}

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
export function EnterpriseQuote({organizationId,kind,lang}:{organizationId:string;kind:'agency'|'factory';lang:string}){
 const c=quoteCopy(lang),id=useId(),[snapshot,setSnapshot]=useState<Quote>(),[error,setError]=useState<'off'|'failed'|null>(null);
 const [seats,setSeats]=useState(''),[busy,setBusy]=useState(false),[review,setReview]=useState(false),[load,reload]=useState(0);
 const acRef=useRef<AbortController|null>(null);
 const contact=useRef<HTMLDialogElement>(null),contactTrigger=useRef<HTMLButtonElement>(null);
 const closeContact=()=>contact.current?.close();
 useEffect(()=>{
  const ac=new AbortController();setSnapshot(undefined);setError(null);setBusy(true);setReview(false);
  void requestQuote(organizationId,ac.signal).then(p=>{if(!ac.signal.aborted){setSnapshot(p);setSeats(p.seats?String(p.seats):'')}})
   .catch(e=>{if(!ac.signal.aborted)setError(e.message==='off'?'off':'failed')})
   .finally(()=>{if(!ac.signal.aborted)setBusy(false)});
  return()=>{ac.abort();acRef.current?.abort();acRef.current=null};
 },[organizationId,load]);
 async function send(action:'request'|'accept'){
  if(!snapshot||busy||acRef.current)return;
  const count=Number(seats);
  if(action==='request'&&(!/^\d{4,7}$/.test(seats)||count<1001||count>1000000))return;
  const ac=new AbortController();acRef.current=ac;setBusy(true);setError(null);
  try{
   const next=await requestQuote(organizationId,ac.signal,{action,revision:snapshot.revision,...(action==='request'?{seats:count}:{})});
   if(!ac.signal.aborted){setSnapshot(next);setReview(false)}
  }catch{if(!ac.signal.aborted)setError('failed')}
  finally{if(acRef.current===ac){acRef.current=null;setBusy(false)}}
 }
 return <section className="notice-box" aria-labelledby={id} aria-busy={busy}>
  <h4 id={id}>{c.enterprise}</h4>
  {error==='failed'&&<p role="alert">{c.failed}</p>}
  {error==='off'&&<>
   <p><button ref={contactTrigger} type="button" className="button button--outline" aria-haspopup="dialog"
    aria-controls={id+'-contact'} onClick={()=>{const dialog=contact.current;if(dialog&&!dialog.open)dialog.showModal()}}>{c.contactForQuote}</button></p>
   <dialog id={id+'-contact'} ref={contact} className="timeax-subscription-dialog" aria-labelledby={id+'-contact-heading'}
    onCancel={e=>{e.preventDefault();e.stopPropagation();closeContact()}}
    onClick={e=>{if(e.target===e.currentTarget){e.stopPropagation();closeContact()}}}
    onClose={e=>{e.stopPropagation();contactTrigger.current?.focus()}}>
    <div className="timeax-subscription-sheet timeax-checkout-summary">
     <header className="timeax-order-header">
      <h2 id={id+'-contact-heading'}>{c.contactForQuote}</h2>
      <button type="button" className="button button--outline button--small" onClick={closeContact}>{c.contactBack}</button>
     </header>
     <HostedSupportContent context="quote"/>
    </div>
   </dialog>
  </>}
  {(!snapshot||error)&&<button type="button" className="button button--outline" disabled={busy} onClick={()=>reload(v=>v+1)}>{c.refresh}</button>}
  {snapshot?.stage&&<p role="status"><strong>{c[snapshot.stage==='requested'?'pending':snapshot.stage]}</strong></p>}
  {snapshot&&(snapshot.stage===null||snapshot.stage==='requested')&&<form className="auth-form" onSubmit={e=>{e.preventDefault();void send('request')}}>
   <label className="field-label">{c.workers}<input type="number" min={1001} max={1000000} step={1} required value={seats}
    onChange={e=>setSeats(e.target.value)}/></label>
   <button type="submit" className="button button--primary" disabled={busy}>{c.request}</button>
  </form>}
  {snapshot&&snapshot.gross!==null&&snapshot.seats!==null&&<>
   <p>{c.workers}: {new Intl.NumberFormat(lang).format(snapshot.seats)} · <strong>{formatPln(snapshot.gross,lang)}</strong> · {c.terms} · {c.gross}</p>
   <button type="button" className="button button--outline" disabled={busy} onClick={()=>setReview(true)}>{c.review}</button>
   {review&&<SubscriptionCheckoutPreview key={snapshot.revision} plan={{seats:snapshot.seats,gross:snapshot.gross}} organizationId={organizationId}
    kind={kind} lang={lang} onBack={()=>setReview(false)}
    reviewAction={snapshot.stage==='offered'?{label:c.accept,disabled:busy,run:()=>void send('accept')}:undefined}/>}
  </>}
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

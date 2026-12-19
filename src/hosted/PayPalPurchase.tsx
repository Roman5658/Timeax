import {useEffect,useRef,useState} from 'react';
import {Link,useLocation} from 'react-router-dom';
import {useTranslation} from 'react-i18next';
import {formatPln} from '../modules/subscriptions/domain/package-pricing';

const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const paypalId=/^[A-Z0-9]{8,32}$/;
type Receipt={seats:number;startsAt:string;endsAt:string};
type Summary={state:'available'|'active'|'expired'|'pending';orderId?:string;seatsUsed?:number;seats?:number;startsAt?:string;endsAt?:string};
type PurchaseResponse={state:string;seatsUsed?:number;seats?:number;startsAt?:string;endsAt?:string;orderId?:string;gross?:number;approvalUrl?:string};
async function payment(body:Record<string,string|number|boolean>,signal?:AbortSignal):Promise<PurchaseResponse>{
 const res=await fetch('/api/timeax/first-purchase',{
  method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',headers:{'Content-Type':'application/json'},
  signal,body:JSON.stringify(body)
 });
 if(res.status===401)return {state:'login'};
 if(res.status===404||res.status===403)return {state:'unavailable'};
 const result=await res.json() as PurchaseResponse;
 if(!result||typeof result.state!=='string')throw new Error('Invalid checkout response');
 return result;
}
const isTerm=(r:PurchaseResponse):r is PurchaseResponse&Receipt=>
 Number.isInteger(r.seats)&&r.seats!>=30&&r.seats!<=1000&&typeof r.startsAt==='string'&&typeof r.endsAt==='string'&&
 Number.isFinite(Date.parse(r.startsAt))&&Date.parse(r.endsAt)>Date.parse(r.startsAt);

export function usePurchaseSummary(organizationId:string){
 const [result,setResult]=useState<{organizationId:string;summary:Summary}>();
 const [version,setVersion]=useState(0),recheck=()=>setVersion(x=>x+1);
 useEffect(()=>{
  if(!uuid.test(organizationId))return;
  const abort=new AbortController();
  void payment({action:'summary',organizationId},abort.signal).then(r=>{
   if(abort.signal.aborted)return;
   if(r.state==='available')setResult({organizationId,summary:{state:r.state}});
   else if(r.state==='pending'&&uuid.test(r.orderId??''))setResult({organizationId,summary:{state:r.state,orderId:r.orderId}});
   else if((r.state==='active'||r.state==='expired')&&isTerm(r))setResult({organizationId,summary:{state:r.state,seats:r.seats,seatsUsed:Number.isSafeInteger(r.seatsUsed)&&r.seatsUsed!>=0?r.seatsUsed:undefined,startsAt:r.startsAt,endsAt:r.endsAt}});
  }).catch(()=>{});
  return()=>abort.abort();
 },[organizationId,version]);
 return {summary:result?.organizationId===organizationId?result.summary:null,recheck};
}

const recoveryCopy={
 pl:{pending:'Płatność jest weryfikowana. Nie opłacaj zamówienia ponownie.',retry:'Sprawdź płatność'},
 ru:{pending:'Проверяем платёж. Не оплачивай заказ повторно.',retry:'Проверить оплату'},
 uk:{pending:'Платіж перевіряється. Не оплачуй замовлення повторно.',retry:'Перевірити оплату'},
 en:{pending:'We are verifying the payment. Do not pay for this order again.',retry:'Check payment'}
} as const;
export function PendingPurchaseRecovery({organizationId,orderId,lang,onSettled}:{
 organizationId:string;orderId:string;lang:string;onSettled:()=>void
}){
 const copy=recoveryCopy[lang as keyof typeof recoveryCopy]??recoveryCopy.en;
 const [busy,setBusy]=useState(false),running=useRef(false);
 async function check(){
  if(running.current)return;
  running.current=true;setBusy(true);
  try{
   const r=await payment({action:'reconcile',organizationId,orderId});
   if(r.state==='settled'&&isTerm(r))onSettled();
  }catch{/* The confirmed payment will be verified on a later check. */}
  finally{running.current=false;setBusy(false);}
 }
 return <div className="notice-box" role="status"><p>{copy.pending}</p>
  <button type="button" className="button button--outline" disabled={busy} onClick={()=>void check()}>{copy.retry}</button>
 </div>;
}

export async function beginFirstPurchase(organizationId:string,baseSeats:number,extras:number,displayGross:number,buyerRevision:number,deliveryEmail:string){
 const result=await payment({action:'create',organizationId,baseSeats,extras,displayGross,autoRenew:false,buyerRevision,deliveryEmail});
 if(result.state==='another-order-exists'&&uuid.test(result.orderId??''))return {state:'replace-required',orderId:result.orderId!} as const;
 if(result.state!=='awaiting-approval'||!result.approvalUrl||!uuid.test(result.orderId??'')||
    result.seats!==baseSeats+extras||result.gross!==displayGross)return {state:'unavailable'} as const;
 const url=new URL(result.approvalUrl);
 if(url.origin!=='https://www.sandbox.paypal.com'||url.username||url.password||!paypalId.test(url.searchParams.get('token')??''))return {state:'unavailable'} as const;
 window.location.assign(url.href);
 return {state:'redirected'} as const;
}
export async function cancelUnpaidOrder(organizationId:string,orderId:string){
 const result=await payment({action:'cancel',organizationId,orderId});
 return result.state==='cancelled';
}
export const discardUnpaidCopy={
 pl:'Anuluj poprzednie zamówienie',ru:'Отменить предыдущий заказ',uk:'Скасувати попереднє замовлення',en:'Cancel the previous order'
} as const;
const labels={
 pl:{title:'Płatność PayPal',check:'Sprawdź płatność',checking:'Sprawdzanie płatności…',done:'Płatność potwierdzona',canceled:'Powrót bez potwierdzenia płatności',pending:'Płatność nie została jeszcze potwierdzona.',unavailable:'Nie można teraz potwierdzić płatności.',back:'Wróć do subskrypcji',login:'Zaloguj się do Timeax i otwórz ponownie ten link.',seats:'Miejsca',until:'Ważność do'},
 ru:{title:'Оплата PayPal',check:'Проверить оплату',checking:'Проверяем оплату…',done:'Оплата подтверждена',canceled:'Возврат без подтверждения оплаты',pending:'Оплата пока не подтверждена.',unavailable:'Не удалось подтвердить оплату.',back:'Вернуться к подписке',login:'Войди в Timeax и снова открой эту ссылку.',seats:'Места',until:'Действует до'},
 uk:{title:'Оплата PayPal',check:'Перевірити оплату',checking:'Перевіряємо оплату…',done:'Оплату підтверджено',canceled:'Повернення без підтвердження оплати',pending:'Оплату ще не підтверджено.',unavailable:'Не вдалося підтвердити оплату.',back:'Повернутися до підписки',login:'Увійди в Timeax і відкрий це посилання знову.',seats:'Місця',until:'Діє до'},
 en:{title:'PayPal payment',check:'Verify payment',checking:'Verifying payment…',done:'Payment confirmed',canceled:'Returned without approving payment',pending:'Payment has not been confirmed yet.',unavailable:'Unable to verify payment.',back:'Back to subscription',login:'Sign in to Timeax and reopen this link.',seats:'Seats',until:'Valid until'}
} as const;
export function PayPalPurchaseReturn(){
 const {i18n}=useTranslation(),lang=(i18n.resolvedLanguage??'pl').split('-')[0];
 const l=labels[lang as keyof typeof labels]??labels.en;
 const {search}=useLocation(),params=new URLSearchParams(search);
 const organizationId=params.get('org')??'',orderId=params.get('order')??'',token=params.get('token')??'';
 const cancelled=params.get('cancel')==='1';
 const valid=uuid.test(organizationId)&&uuid.test(orderId)&&!['org','order','token','cancel'].some(k=>params.getAll(k).length>1);
 const canVerify=valid&&!cancelled&&paypalId.test(token);
 const [result,setResult]=useState<PurchaseResponse>(),[busy,setBusy]=useState(false),running=useRef(false);
 const discard=discardUnpaidCopy[lang as keyof typeof discardUnpaidCopy]??discardUnpaidCopy.en;
 async function cancel(){
  if(!valid||!cancelled||running.current)return;
  running.current=true;setBusy(true);
  try{setResult({state:await cancelUnpaidOrder(organizationId,orderId)?'cancelled':'unavailable'});}
  catch{setResult({state:'unavailable'});}
  finally{running.current=false;setBusy(false);}
 }
 const receipt=result?.state==='settled'&&isTerm(result)&&Number.isSafeInteger(result.gross)?result:null;
 async function verify(){
  if(!canVerify||running.current)return;
  running.current=true;setBusy(true);
  try{setResult(await payment({action:'finish',organizationId,orderId,providerToken:token}));}
  catch{setResult({state:'unavailable'});}
  finally{running.current=false;setBusy(false);}
 }
 return <main className="timeax-order-checkout" aria-label={l.title} style={{maxWidth:'36rem',margin:'3rem auto',padding:'1rem'}}>
  <h1>{l.title}</h1>
  {receipt?<><p role="status">{l.done}</p><dl className="timeax-order-totals">
   <div><dt>{l.seats}</dt><dd>{receipt.seats}</dd></div>
   <div><dt>{l.title}</dt><dd>{formatPln(receipt.gross!,lang)}</dd></div>
   <div><dt>{l.until}</dt><dd>{new Intl.DateTimeFormat(lang,{dateStyle:'medium',timeZone:'Europe/Warsaw'}).format(new Date(receipt.endsAt))}</dd></div>
  </dl></>:cancelled&&valid?<>
   <p role="status">{result?.state==='unavailable'?l.unavailable:l.canceled}</p>
   {result?.state!=='cancelled'&&<button type="button" className="button button--outline" disabled={busy} onClick={()=>void cancel()}>{discard}</button>}
  </>:<>
   {!canVerify||result&&!busy?<p role="status">{result?.state==='login'?l.login:
    ['not-confirmed','order-not-confirmed'].includes(result?.state??'')?l.pending:l.unavailable}</p>:null}
   {canVerify&&<button type="button" className="button button--primary" disabled={busy} onClick={()=>void verify()}>{busy?l.checking:l.check}</button>}
  </>}
  <p><Link to={valid?'/workspace/'+organizationId+'/subscription':'/'}>{l.back}</Link></p>
 </main>;
}

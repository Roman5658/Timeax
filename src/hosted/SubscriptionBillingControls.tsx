import {useEffect,useRef,useState} from 'react';
import {billingNotice,billingNoticeSnoozeMs,type BillingManagementSnapshot} from '../modules/subscriptions/domain/billing-management.mjs';

const words={
 pl:{accessUntil:'Dostęp do',noPlan:'Brak aktywnego pakietu',paymentDue:'Odnów abonament',ending:'Pakiet wkrótce wygasa',seatLimit:'Brak wolnych miejsc',seatLow:'Zostało niewiele miejsc',later:'Przypomnij później',consent:'Włącz automatyczne odnawianie co miesiąc',off:'Wyłącz automatyczne odnawianie',stopped:'Automatyczne odnawianie wyłączone',failed:'Nie udało się potwierdzić wyłączenia. Spróbuj ponownie.',working:'Wyłączanie…'},
 ru:{accessUntil:'Доступ до',noPlan:'Нет активного тарифа',paymentDue:'Пора продлить подписку',ending:'Тариф скоро закончится',seatLimit:'Свободных мест нет',seatLow:'Мест осталось мало',later:'Напомнить позже',consent:'Продлевать подписку автоматически каждый месяц',off:'Отключить автопродление',stopped:'Автопродление отключено',failed:'Не удалось подтвердить отключение. Попробуй ещё раз.',working:'Отключаем…'},
 uk:{accessUntil:'Доступ до',noPlan:'Немає активного тарифу',paymentDue:'Час поновити підписку',ending:'Тариф незабаром закінчиться',seatLimit:'Вільних місць немає',seatLow:'Залишилося мало місць',later:'Нагадати пізніше',consent:'Автоматично поновлювати підписку щомісяця',off:'Вимкнути автопоновлення',stopped:'Автопоновлення вимкнено',failed:'Не вдалося підтвердити вимкнення. Спробуй ще раз.',working:'Вимикаємо…'},
 en:{accessUntil:'Access until',noPlan:'No active plan',paymentDue:'Renew your subscription',ending:'Your plan ends soon',seatLimit:'No seats left',seatLow:'Running low on seats',later:'Remind me later',consent:'Renew automatically each month',off:'Turn off auto-renewal',stopped:'Auto-renewal is off',failed:'Could not confirm cancellation. Try again.',working:'Turning off…'}
};
export function subscriptionBillingCopy(lang:string){return words[lang.split('-')[0] as keyof typeof words]??words.en;}

export function SubscriptionBillingNotice({organizationId,lang,snapshot,used,onReview}:{organizationId:string;lang:string;snapshot?:BillingManagementSnapshot|null;used:number|null;onReview:()=>void}){
 const c=subscriptionBillingCopy(lang);
 const [now,setNow]=useState(Date.now);
 const [dismissed,setDismissed]=useState<{key:string;until:number}>();
 const notice=billingNotice({organizationId,snapshot,used,now});
 const key=notice?'timeax:billing-note:'+encodeURIComponent(organizationId)+':'+notice.kind:null;
 let stored=0;
 try{if(key)stored=Number(window.localStorage.getItem(key))||0}catch{/* optional persistence */}
 const until=Math.max(stored,dismissed?.key===key?dismissed?.until??0:0);
 useEffect(()=>{
  const timer=window.setTimeout(()=>setNow(Date.now()),until>now?Math.min(until-now,60_000):60_000);
  return()=>window.clearTimeout(timer);
 },[now,until]);
 if(!notice||!key||until>now)return null;
 return <div style={{display:'flex',gap:8,alignItems:'center',flexWrap:'wrap',marginBlock:'0.45rem'}}>
  <button type="button" className="button button--outline button--small" onClick={onReview}>{c[notice.kind]}</button>
  <button type="button" className="button button--outline button--small" aria-label={c.later} title={c.later} onClick={()=>{
   const next=Date.now()+billingNoticeSnoozeMs;setDismissed({key,until:next});
   try{window.localStorage.setItem(key,String(next))}catch{/* optional persistence */}
  }}>×</button>
 </div>;
}

export function DisableSubscriptionRenewal({lang,cancel}:{lang:string;cancel:()=>Promise<{autoRenew:false;accessUntil:number}>}){
 const c=subscriptionBillingCopy(lang),[state,setState]=useState<'ready'|'busy'|'failed'|'off'>('ready');
 const running=useRef(false),[accessUntil,setAccessUntil]=useState<number>();
 if(state==='off'&&accessUntil!==undefined)return <small role="status">{c.stopped}. {c.accessUntil} {new Intl.DateTimeFormat(lang,{timeZone:'Europe/Warsaw',dateStyle:'medium'}).format(accessUntil)}.</small>;
 return <div>
  <button type="button" className="button button--outline button--small" disabled={state==='busy'} onClick={async()=>{
   if(running.current)return;running.current=true;setState('busy');
   try{const confirmation=await cancel();if(confirmation.autoRenew!==false||!Number.isFinite(new Date(confirmation.accessUntil).getTime()))throw Error();
    setAccessUntil(confirmation.accessUntil);setState('off');
   }catch{setState('failed')}finally{running.current=false}
  }}>{state==='busy'?c.working:c.off}</button>
  {state==='failed'&&<small role="status">{c.failed}</small>}
 </div>;
}

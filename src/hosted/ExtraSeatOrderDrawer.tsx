import {useEffect,useId,useRef,useState} from 'react';
import {capacityForExtras,extraSeatGross,formatPln,initialSubscriptionQuote,type StandardPackage} from '../modules/subscriptions/domain/package-pricing';
import {billingSettingsCopy} from './billing-settings-copy';
import {checkoutCopy} from './subscription-checkout-copy';
import {quoteCopy} from './quote-copy';
import {subscriptionOrderCopy} from './subscription-order-copy';
import {subscriptionPromoCopy} from './SubscriptionPromo';

const words={
 pl:{title:'Dodatkowe miejsca',apply:'Zastosuj',minus:'Usuń jedno miejsce',plus:'Dodaj jedno miejsce',cancel:'Anuluj'},
 ru:{title:'Дополнительные места',apply:'Применить',minus:'Убрать одно место',plus:'Добавить одно место',cancel:'Отмена'},
 uk:{title:'Додаткові місця',apply:'Застосувати',minus:'Прибрати одне місце',plus:'Додати одне місце',cancel:'Скасувати'},
 en:{title:'Extra seats',apply:'Apply',minus:'Remove one seat',plus:'Add one seat',cancel:'Cancel'}
};
export function ExtraSeatOrderDrawer({lang,plan,count,discountedBaseGross,promoPending,onApply}:{
 lang:string;plan:StandardPackage;count:number;discountedBaseGross?:number;promoPending:boolean;onApply:(quantity:number)=>void
}){
 const c=subscriptionOrderCopy(lang),b=checkoutCopy(lang),w=words[lang as keyof typeof words]??words.en;
 const id=useId(),drawer=useRef<HTMLDialogElement>(null),trigger=useRef<HTMLButtonElement>(null),picker=useRef<HTMLInputElement>(null);
 const timer=useRef<number|undefined>(undefined),closingRef=useRef(false);
 const [opened,setOpened]=useState(false),[closing,setClosing]=useState(false),[draft,setDraft]=useState('');
 const max=capacityForExtras(plan.seats);
 const amount=/^\d{1,2}$/.test(draft)?Number(draft):undefined;
 const valid=amount!==undefined&&amount<=max;
 const preview=valid?initialSubscriptionQuote(plan,amount):undefined;
 const fmt=(gross:number)=>formatPln(gross,lang);
 useEffect(()=>()=>{window.clearTimeout(timer.current)},[]);
 useEffect(()=>{if(opened)picker.current?.focus({preventScroll:true})},[opened]);
 if(max===0)return null;
 function open(){
  const el=drawer.current;
  if(!el||el.open)return;
  closingRef.current=false;setClosing(false);setDraft(String(count));setOpened(true);el.showModal();
 }
 function finish(){
  window.clearTimeout(timer.current);
  if(drawer.current?.open)drawer.current.close();
 }
 function dismiss(){
  if(!drawer.current?.open||closingRef.current)return;
  closingRef.current=true;
  if(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches){finish();return}
  setClosing(true);timer.current=window.setTimeout(finish,200);
 }
 return <>
  <button ref={trigger} type="button" className="button button--outline button--small timeax-extra-trigger" aria-haspopup="dialog"
   aria-controls={id+'-panel'} onClick={open}>{c.add}{count>0?' · '+count:''}</button>
  <dialog ref={drawer} id={id+'-panel'} className="timeax-subscription-dialog timeax-extra-drawer" data-closing={closing}
   aria-labelledby={id+'-heading'}
   onCancel={e=>{if(e.target===e.currentTarget){e.preventDefault();e.stopPropagation();dismiss()}}}
   onClick={e=>{if(e.target===e.currentTarget){e.stopPropagation();dismiss()}}}
   onClose={e=>{if(e.target===e.currentTarget){e.stopPropagation();setOpened(false);setClosing(false);closingRef.current=false;trigger.current?.focus({preventScroll:true})}}}>
   {opened&&<div className="timeax-subscription-sheet" inert={closing}>
    <header className="timeax-order-header"><h2 id={id+'-heading'}>{w.title}</h2>
     <button type="button" className="button button--outline button--small" disabled={closing} onClick={dismiss}>{billingSettingsCopy(lang).modalClose}</button>
    </header>
    <form className="auth-form" onSubmit={e=>{e.preventDefault();if(!valid||closingRef.current)return;onApply(amount);dismiss()}}>
     <label className="field-label" htmlFor={id+'-quantity'}>{c.number}</label>
     <div className="timeax-seat-stepper">
      <button type="button" className="button button--outline" aria-label={w.minus} disabled={!valid||amount===0||closing}
       onClick={()=>setDraft(String(Math.max(0,(amount??0)-1)))}>−</button>
      <input ref={picker} id={id+'-quantity'} type="number" inputMode="numeric" min={0} max={max} step={1} required value={draft}
       onChange={e=>setDraft(e.currentTarget.value)} />
      <button type="button" className="button button--outline" aria-label={w.plus} disabled={valid&&amount===max||closing}
       onClick={()=>setDraft(String(Math.min(max,valid?amount+1:1)))}>+</button>
     </div>
     <small>{c.limit.replace('{n}',new Intl.NumberFormat(lang).format(max))} · {fmt(extraSeatGross)} {b.extraPrice}</small>
     <dl className="timeax-order-totals" aria-live="polite">
      <div><dt>{c.extras}</dt><dd>{preview?fmt(preview.extrasGross):'—'}</dd></div>
      <div className="timeax-order-payable"><dt>{discountedBaseGross!==undefined?subscriptionPromoCopy(lang).first:c.monthly}</dt>
       <dd><strong>{preview&&!promoPending?fmt((discountedBaseGross??preview.baseGross)+preview.extrasGross):'—'}</strong></dd></div>
      {discountedBaseGross!==undefined&&preview&&<div><dt>{subscriptionPromoCopy(lang).renewal}</dt><dd>{fmt(preview.gross)} / {c.month}</dd></div>}
     </dl>
     <div className="form-actions"><button type="submit" className="button button--primary" disabled={!valid||closing}>{w.apply}</button>
      <button type="button" className="button button--outline" disabled={closing} onClick={dismiss}>{w.cancel}</button>
      {!!amount&&<button type="button" className="button button--outline" disabled={closing} onClick={()=>setDraft('0')}>{quoteCopy(lang).clearExtras}</button>}
     </div>
    </form>
   </div>}
  </dialog>
 </>;
}

import {useEffect,useState} from 'react';
import {Link} from 'react-router-dom';
import {useTranslation} from 'react-i18next';
import {BILLING_PROFILE_SAVED_EVENT,savedBillingProfile} from './BillingProfileSettings';
import {BILLING_PROFILE_SNOOZE_MS,billingReminderKey,snoozeUntil} from './billing-profile-reminder.mjs';

const messages={
 pl:['Uzupełnij dane do faktury','Przypomnij za 3 dni'],
 ru:['Заполни реквизиты для фактуры','Напомнить через 3 дня'],
 uk:['Заповни реквізити для рахунку','Нагадати через 3 дні'],
 en:['Complete your invoice details','Remind me in 3 days'],
} as const;

export function BillingProfileReminder({organizationId,membershipId,settingsHref}:{organizationId:string;membershipId:string;settingsHref:string}){
 const {i18n}=useTranslation();
 const lang=(i18n.resolvedLanguage??i18n.language??'pl').split('-')[0];
 const [title,close]=messages[lang as keyof typeof messages]??messages.en;
 const key=billingReminderKey(organizationId,membershipId);
 const [until,setUntil]=useState(()=>readSnooze(key));
 const [missing,setMissing]=useState(false);
 const [checked,setChecked]=useState(0);
 useEffect(()=>{
  if(!until)return;
  const timer=window.setTimeout(()=>{setUntil(0);setChecked(v=>v+1)},Math.max(0,until-Date.now()));
  return()=>window.clearTimeout(timer);
 },[until]);
 useEffect(()=>{
  if(until)return;
  const ac=new AbortController();
  setMissing(false);
  void savedBillingProfile(organizationId,ac.signal)
   .then(({profile})=>{if(!ac.signal.aborted)setMissing(profile===null)})
   .catch(()=>{/* A failed read is not proof of missing details. */});
  function saved(e:Event){
   if((e as CustomEvent<{organizationId:string}>).detail?.organizationId!==organizationId)return;
   ac.abort();setMissing(false);try{window.localStorage.removeItem(key)}catch{/* storage can be disabled */}
  }
  window.addEventListener(BILLING_PROFILE_SAVED_EVENT,saved);
  return()=>{ac.abort();window.removeEventListener(BILLING_PROFILE_SAVED_EVENT,saved)};
 },[organizationId,key,until,checked]);
 useEffect(()=>{
  function sync(e:StorageEvent){if(e.key===key||e.key===null){setMissing(false);setUntil(readSnooze(key));setChecked(v=>v+1)}}
  window.addEventListener('storage',sync);return()=>window.removeEventListener('storage',sync)
 },[key]);
 function dismiss(){
  const next=Date.now()+BILLING_PROFILE_SNOOZE_MS;
  setMissing(false);setUntil(next);
  try{window.localStorage.setItem(key,String(next))}catch{/* keep dismissal for this mount */}
 }
 if(!missing||until)return null;
 return <aside className="notice-box" aria-label={title} style={{display:'flex',gap:12,alignItems:'center',justifyContent:'space-between'}}>
  <Link to={settingsHref.split('#')[0]+'#billing-profile'}>{title}</Link>
  <button type="button" className="button button--outline button--small" aria-label={close} title={close} onClick={dismiss}>×</button>
 </aside>;
}
function readSnooze(key:string){
 try{return snoozeUntil(window.localStorage.getItem(key),Date.now())}catch{return 0}
}

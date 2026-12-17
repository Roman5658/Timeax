import {useEffect,useMemo,useState} from 'react';
import {useTranslation} from 'react-i18next';
import {AgencyBookDrawer} from './AgencyBookDrawer';
import {StationaryCardJournal} from './StationaryCardJournal';
import {journalCards,stationaryJournalEndpoint} from './stationary-journal-scope';

const copy={
 ru:['Журнал NFC','Площадка','Карта (дата привязки)','На этой площадке нет карт с доступным журналом.','Не удалось загрузить карты.'],
 pl:['Dziennik NFC','Zakład','Karta (data powiązania)','Nie ma kart z dostępnym dziennikiem.','Nie udało się wczytać kart.'],
 uk:['Журнал NFC','Майданчик','Картка (дата прив’язки)','На цьому майданчику немає карток із доступним журналом.','Не вдалося завантажити картки.'],
 en:['NFC journal','Worksite','Card (paired on)','No cards with a journal at this site.','The cards could not be loaded.'],
} as const;
export const nfcJournalTitle=(lang:string)=>getWords(lang)[0];
const getWords=(lang:string)=>copy[lang.split('-')[0] as keyof typeof copy]??copy.en;

export function NfcJournalCabinet({kind,organizationId,sites,onClose}:{kind:'agency'|'factory';organizationId:string;sites:readonly {id:string;name:string}[];onClose:()=>void}){
 const {t,i18n}=useTranslation(),lang=i18n.resolvedLanguage??'en',w=getWords(lang);
 const [site,S]=useState(sites.length===1?sites[0].id:''),[card,C]=useState(''),[revision,R]=useState(0);
 const [lookup,L]=useState<{endpoint:string;revision:number;cards:ReturnType<typeof journalCards>|null}>();
 const allowed=useMemo(()=>sites.map(s=>s.id),[sites]),endpoint=stationaryJournalEndpoint(kind,organizationId,site,allowed);
 const matching=lookup?.endpoint===endpoint&&lookup?.revision===revision?lookup:undefined;
 const cards=matching?.cards,active=cards?.find(c=>c.id===card)??(cards?.length===1?cards[0]:undefined);
 const date=new Intl.DateTimeFormat(lang,{timeZone:'Europe/Warsaw',dateStyle:'short',timeStyle:'short'});
 useEffect(()=>{
  if(!endpoint)return;
  const controller=new AbortController();
  void fetch(endpoint,{credentials:'same-origin',cache:'no-store',redirect:'error',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(10000)])})
   .then(response=>{if(!response.ok)throw Error();return response.json()})
   .then(value=>{if(!controller.signal.aborted)L({endpoint,revision,cards:journalCards(value,organizationId,site)})})
   .catch(()=>{if(!controller.signal.aborted)L({endpoint,revision,cards:null})});
  return()=>controller.abort();
 },[endpoint,site,organizationId,revision]);
 return <AgencyBookDrawer centered title={w[0]} closeLabel={t('timecards.close')} onClose={onClose}>
  {!sites.length?<p>{w[3]}</p>:<label className="field-label">{w[1]}<select value={endpoint?site:''} onChange={e=>{S(e.target.value);C('');R(v=>v+1)}}>
   <option value="">{t('timecards.choose')}</option>{sites.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
  </select></label>}
  {endpoint&&!matching&&<p role="status">{t('timecards.checking')}</p>}
  {matching?.cards===null&&<p role="alert">{w[4]} <button type="button" className="button button--outline" onClick={()=>R(v=>v+1)}>{t('timecards.refresh')}</button></p>}
  {cards?.length===0&&<p>{w[3]}</p>}
  {!!cards?.length&&<label className="field-label">{w[2]}<select value={active?.id??''} onChange={e=>C(e.target.value)}>
   <option value="">{t('timecards.choose')}</option>{cards.map((c,i)=><option key={c.id} value={c.id}>{i+1} · {date.format(new Date(c.verifiedAt))}</option>)}
  </select></label>}
  {endpoint&&active&&<StationaryCardJournal key={endpoint+':'+active.id+':'+revision} cardId={active.id} language={lang} read={async (day,signal,cursor)=>{
    const response=await fetch(endpoint,{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',signal,
     headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'read-break-journal',cardId:active.id,day,...(cursor?{cursor}:{})})});
    if(!response.ok)throw Error();
    return response.json();
   }}/>}
 </AgencyBookDrawer>;
}

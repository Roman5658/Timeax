import {useEffect,useState} from 'react';

const words={
 ru:{open:'Незавершённые отметки NFC',hint:'Здесь только отметки старше 24 часов. Снятие отметки не начисляет часы. После этого руководитель может записать фактическое время вручную.',empty:'Старых открытых отметок нет.',checking:'Проверяем отметки…',refresh:'Обновить список',clear:'Снять отметку',reason:'Причина',confirm:'Да, снять отметку без начисления часов',cancel:'Отмена',done:'Отметка снята. Часы не начислены.',failed:'Не удалось снять отметку. Обнови список перед повторной попыткой.',unavailable:'Не удалось загрузить отметки. Попробуй обновить список.'},
 pl:{open:'Niezakończone rejestracje NFC',hint:'Tutaj są tylko wpisy starsze niż 24 godziny. Usunięcie otwartego wpisu nie nalicza godzin. Brygadzista może następnie wpisać faktyczny czas pracy.',empty:'Brak starszych otwartych wpisów.',checking:'Sprawdzamy wpisy…',refresh:'Odśwież listę',clear:'Usuń otwarty wpis',reason:'Powód',confirm:'Tak, usuń wpis bez naliczania godzin',cancel:'Anuluj',done:'Usunięto otwarty wpis. Godzin nie naliczono.',failed:'Nie udało się potwierdzić usunięcia. Odśwież listę przed ponowną próbą.',unavailable:'Nie udało się wczytać wpisów. Spróbuj odświeżyć listę.'},
 uk:{open:'Незавершені відмітки NFC',hint:'Тут лише відмітки, відкриті понад 24 години тому. Зняття відмітки не нараховує годин. Після цього керівник може внести фактичний час вручну.',empty:'Старих відкритих відміток немає.',checking:'Перевіряємо відмітки…',refresh:'Оновити список',clear:'Зняти відмітку',reason:'Причина',confirm:'Так, зняти відмітку без нарахування годин',cancel:'Скасувати',done:'Відмітку знято. Години не нараховано.',failed:'Не вдалося підтвердити зняття. Онови список перед повторною спробою.',unavailable:'Не вдалося завантажити відмітки. Спробуй оновити список.'},
 en:{open:'Unfinished NFC clock-ins',hint:'Only clock-ins older than 24 hours are shown. Clearing one adds no hours. The foreman can then record the actual hours manually.',empty:'No old open clock-ins.',checking:'Checking clock-ins…',refresh:'Refresh list',clear:'Clear clock-in',reason:'Reason',confirm:'Yes, clear without adding hours',cancel:'Cancel',done:'Clock-in cleared. No hours were added.',failed:'Could not confirm the change. Refresh the list before trying again.',unavailable:'Could not load clock-ins. Try refreshing the list.'},
} as const;
type ClockIn={id:string;memberId:string;startMs:number};
const uuid=(v:unknown)=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(v);

export function OwnNfcOverdue({org,site,language,workerLabel,onCleared}:{org:string;site:string;language:string;workerLabel:(id:string)=>string;onCleared:()=>void}){
 const c=Object.hasOwn(words,language)?words[language as keyof typeof words]:words.en;
 const [open,setOpen]=useState(false),[revision,refresh]=useState(0),[rows,setRows]=useState<ClockIn[]>();
 const [target,setTarget]=useState<ClockIn>(),[reason,setReason]=useState(''),[busy,setBusy]=useState(false);
 const [notice,setNotice]=useState('');
 const url='/api/factory-profile/'+org+'/worksite/'+site+'/stationary-card';
 const at=new Intl.DateTimeFormat(language,{timeZone:'Europe/Warsaw',dateStyle:'short',timeStyle:'short'});
 async function action(input:object,signal?:AbortSignal){
  const res=await fetch(url,{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',signal,
   headers:{'Content-Type':'application/json'},body:JSON.stringify(input)});
  if(!res.ok)throw Error();
  return res.json();
 }
 useEffect(()=>{
  if(!open)return;
  const controller=new AbortController();
  setRows(undefined);setTarget(undefined);setReason('');setNotice('');
  void action({action:'list-overdue'},controller.signal).then(result=>{
   if(controller.signal.aborted)return;
   if(!Array.isArray(result?.items)||result.items.length>30||!result.items.every((r:ClockIn)=>r&&uuid(r.id)&&uuid(r.memberId)&&
      Number.isSafeInteger(r.startMs)&&r.startMs>=1000000000000&&r.startMs<=9999999999999))throw Error();
   setRows(result.items);
  }).catch(()=>{if(!controller.signal.aborted)setNotice(c.unavailable)});
  return()=>controller.abort();
 },[open,revision,url,c.unavailable]);
 const trimmed=reason.trim();
 const valid=trimmed.length>=3&&trimmed.length<=120&&new TextEncoder().encode(trimmed).length<=240&&!/[\p{Cc}\p{Cf}]/u.test(trimmed);
 async function clear(){
  if(!target||busy||!valid)return;
  setBusy(true);setNotice('');
  try{
   const result=await action({action:'clear-overdue',id:target.id,startMs:target.startMs,reason:trimmed,confirmed:true});
   if(result?.state!=='cleared'||result.id!==target.id)throw Error();
   setRows(rows=>rows?.filter(r=>r.id!==target.id));setTarget(undefined);setReason('');setNotice(c.done);onCleared();
  }catch{setNotice(c.failed)}finally{setBusy(false)}
 }
 return <section className="notice-box" aria-busy={busy}>
  <button type="button" className="button button--outline" aria-expanded={open} disabled={busy} onClick={()=>setOpen(x=>!x)}>{c.open}</button>
  {open&&<><p>{c.hint}</p>
   <button type="button" className="button button--quiet" disabled={busy} onClick={()=>refresh(x=>x+1)}>{c.refresh}</button>
   {!rows&&!notice&&<p role="status">{c.checking}</p>}
   {rows?.length===0&&<p>{c.empty}</p>}
   {!!rows?.length&&<ul className="hosted-site-list">{rows.map(row=><li key={row.id}><strong>{workerLabel(row.memberId)}</strong>{' · '}{at.format(row.startMs)}{' '}
    {target?.id===row.id?<div role="group" aria-label={c.clear}>
     <label className="field-label">{c.reason}<input value={reason} onChange={e=>setReason(e.target.value)} maxLength={120} disabled={busy}/></label>
     <div className="form-actions"><button type="button" className="button button--primary" disabled={!valid||busy} onClick={()=>void clear()}>{c.confirm}</button>
      <button type="button" className="button button--outline" disabled={busy} onClick={()=>{setTarget(undefined);setReason('')}}>{c.cancel}</button></div>
    </div>:<button type="button" className="button button--outline button--small" disabled={busy} onClick={()=>{setTarget(row);setNotice('');setReason('')}}>{c.clear}</button>}
   </li>)}</ul>}
   {notice&&<p role={notice===c.done?'status':'alert'}>{notice}</p>}
  </>}
 </section>;
}

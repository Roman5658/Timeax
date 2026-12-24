import {useEffect,useRef,useState} from 'react';
import {useTranslation} from 'react-i18next';
import {useMemberNames} from './MemberNames';
const words={
 ru:['NFC без интернета','Начало','Окончание','Требуется уточнение','Записано в табель','Отклонено','Выбрать начало','Подтвердить смену','Отклонить отметку','Ожидает отметку начала','Ожидает отметку окончания','Не удалось сохранить решение. Проверьте табель и повторите.','Обычная отметка NFC','Отложенная отметка','Отклонить эту отметку?'],
 pl:['NFC bez internetu','Początek','Koniec','Wymaga wyjaśnienia','Zapisano w ewidencji','Odrzucono','Wybierz początek','Zatwierdź zmianę','Odrzuć odbicie','Brak początku','Brak końca','Nie udało się zapisać decyzji. Sprawdź ewidencję i ponów.','Zwykłe odbicie NFC','Odbicie offline','Odrzucić to odbicie?'],
 uk:['NFC без інтернету','Початок','Кінець','Потребує уточнення','Записано в табель','Відхилено','Вибрати початок','Підтвердити зміну','Відхилити відмітку','Чекає на відмітку початку','Чекає на відмітку кінця','Не вдалося зберегти рішення. Перевірте табель і повторіть.','Звичайна відмітка NFC','Відкладена відмітка','Відхилити цю відмітку?'],
 en:['Offline NFC','Start','End','Needs clarification','Recorded in timesheet','Rejected','Select clock-in','Approve shift','Reject mark','Awaiting clock-in','Awaiting clock-out','Could not save the decision. Check the timesheet and retry.','Online NFC mark','Offline mark','Reject this mark?'],
};
type Mark={id:string;memberId:string;siteId:string;cardId:string;generation:string;site:string;action:'start'|'end';observedAt:string;state:'pending_review'|'approved'|'rejected';source:'online'|'offline'};
const uuid=(x:unknown)=>typeof x==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(x);
const markValid=(x:Mark)=>x&&uuid(x.id)&&uuid(x.memberId)&&uuid(x.siteId)&&uuid(x.cardId)&&typeof x.site==='string'&&Number.isFinite(Date.parse(x.observedAt))&&Number.isFinite(Date.parse(x.generation))&&['start','end'].includes(x.action)&&['pending_review','approved','rejected'].includes(x.state)&&['online','offline'].includes(x.source);
async function call(org:string,action:string,input:Record<string,string>,signal?:AbortSignal){const r=await fetch('/api/nfc/stationary-clock/offline/review',{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',headers:{'Content-Type':'application/json'},body:JSON.stringify({organizationId:org,action,input}),signal});if(!r.ok||r.headers.get('content-type')?.split(';')[0]!=='application/json')throw Error(String(r.status));return r.json()}
export function useOfflineNfcReview(org:string|undefined,role:string){
 const [state,S]=useState<{org:string;rows:Mark[];pendingCount:number}>(),[rev,R]=useState(0);
 useEffect(()=>{S(undefined);if(!org)return;const controller=new AbortController();let busy=false,disabled=false;
  async function load(){if(!org||busy||disabled||document.hidden)return;busy=true;try{const r=await call(org,'list',{},controller.signal);if(!controller.signal.aborted&&r.role===role&&Array.isArray(r.items)&&r.items.length<=100&&r.items.every(markValid)&&Number.isSafeInteger(r.pendingCount)&&r.pendingCount>=0)S({org,rows:r.items,pendingCount:r.pendingCount})}catch(e){if(e instanceof Error&&e.message==='404')disabled=true;}finally{busy=false}}
  void load();const timer=window.setInterval(load,60000);window.addEventListener('focus',load);document.addEventListener('visibilitychange',load);return()=>{controller.abort();window.clearInterval(timer);window.removeEventListener('focus',load);document.removeEventListener('visibilitychange',load)};
 },[org,role,rev]);
 return {rows:state?.org===org?state?.rows??[]:[],pendingCount:state?.org===org?state?.pendingCount??0:0,refresh:()=>R(x=>x+1)};
}
const time=(x:Mark)=>Date.parse(x.observedAt);
function matchesStart(s:Mark,e:Mark){return s.state==='pending_review'&&s.action==='start'&&s.memberId===e.memberId&&s.siteId===e.siteId&&s.cardId===e.cardId&&s.generation===e.generation&&time(s)<time(e)&&time(e)-time(s)<=86400000}
export function OfflineNfcReviewPanel({org,admin,rows,refresh}:{org:string;admin:boolean;rows:Mark[];refresh:()=>void}){
 const {i18n}=useTranslation(),c=words[(i18n.resolvedLanguage??'en').split('-')[0] as keyof typeof words]??words.en;
 const {label}=useMemberNames(admin&&rows.length?org:undefined);
 const [selected,S]=useState<Record<string,string>>({}),[error,E]=useState(''),[busy,B]=useState(false),lock=useRef(false);
 const date=new Intl.DateTimeFormat(i18n.resolvedLanguage,{timeZone:'Europe/Warsaw',dateStyle:'short',timeStyle:'short'});
 const pending=rows.filter(x=>x.state==='pending_review'),ends=pending.filter(x=>x.action==='end'&&x.source==='offline');
 const starts=pending.filter(x=>x.action==='start'&&x.source==='offline'&&!ends.some(e=>matchesStart(x,e)));
 async function decide(action:'approve'|'reject',input:Record<string,string>){if(lock.current)return;if(action==='reject'&&!window.confirm(c[14]))return;lock.current=true;B(true);E('');try{const r=await call(org,action,input);if(r.state!==(action==='approve'?'approved':'rejected')||r.id!==(action==='approve'?input.endId:input.id))throw Error();refresh();window.dispatchEvent(new Event('timeax-timecards-changed'))}catch{E(c[11])}finally{B(false);lock.current=false}}
 const visible=admin?[...ends,...starts]:rows.filter(x=>x.source==='offline'&&x.state!=='approved');if(!visible.length)return null;
 const fmt=(x:Mark)=>date.format(new Date(x.observedAt));
 return <section className="dashboard-panel" id="offline-nfc-review"><h2>{c[0]} {admin&&pending.filter(x=>x.source==='offline').length>0&&<span className="timeax-review-count">{pending.filter(x=>x.source==='offline').length}</span>}</h2>{error&&<p role="alert">{error}</p>}
 {visible.map(x=>{const choices=pending.filter(s=>matchesStart(s,x)),choice=choices.length===1?choices[0]:choices.find(s=>s.id===selected[x.id]);return <article key={x.id} className="notice-box"><h3>{[admin?label(x.memberId):undefined,x.site].filter(Boolean).join(' · ')}</h3><p>{x.action==='start'?c[1]:c[2]}: <strong>{fmt(x)}</strong> · {c[x.state==='approved'?4:x.state==='rejected'?5:x.action==='start'?10:3]}</p>
 {admin&&x.state==='pending_review'&&<>{x.action==='end'?<>{choices.length>0?<label className="field-label">{c[6]}<select value={choice?.id??''} disabled={busy} onChange={e=>S(v=>({...v,[x.id]:e.target.value}))}><option value="">{c[6]}</option>{choices.map(s=><option key={s.id} value={s.id}>{fmt(s)} · {c[s.source==='online'?12:13]}</option>)}</select></label>:<p>{c[9]}</p>}
 <button className="button button--primary" type="button" disabled={busy||!choice} onClick={()=>choice&&void decide('approve',{startId:choice.id,startSource:choice.source,endId:x.id})}>{c[7]}</button></>:<p>{c[10]}</p>}
 <button className="button button--outline" type="button" disabled={busy} onClick={()=>void decide('reject',{id:x.id})}>{c[8]}</button></>}</article>})}
 </section>;
}

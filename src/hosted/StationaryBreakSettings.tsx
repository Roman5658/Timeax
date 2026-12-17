import {useEffect,useId,useRef,useState} from 'react';
export type CardBreakConfig={mode:'legacy'|'track-paid'|'deduct-unpaid';revision:number};
export const isCardBreakConfig=(v:unknown):v is CardBreakConfig=>{
 const c=v as CardBreakConfig;
 return !!c&&['legacy','track-paid','deduct-unpaid'].includes(c.mode)&&Number.isSafeInteger(c.revision)&&c.revision>=0;
};
const words={
 ru:['Перерывы по NFC','Выключены: начало и конец смены','Отмечать, не вычитать','Отмечать и вычитать','Сохранить режим','Для следующих смен. Перезаписывать карту не нужно.','Журнал отметок','Показать','Нет отметок за день','Не удалось загрузить журнал','Показаны последние 200 отметок.','Карта считана','Начало смены','Начало перерыва','Конец перерыва','Конец смены','Дата'],
 pl:['Przerwy NFC','Wyłączone: początek i koniec zmiany','Rejestruj, nie odejmuj','Rejestruj i odejmuj','Zapisz tryb','Dla kolejnych zmian. Nie trzeba ponownie zapisywać karty.','Dziennik odczytów','Pokaż','Brak wpisów w tym dniu','Nie udało się wczytać dziennika','Ostatnie 200 odczytów.','Odczyt karty','Początek zmiany','Początek przerwy','Koniec przerwy','Koniec zmiany','Data'],
 uk:['Перерви NFC','Вимкнено: початок і кінець зміни','Відмічати, не віднімати','Відмічати й віднімати','Зберегти режим','Для наступних змін. Перезаписувати картку не потрібно.','Журнал відміток','Показати','Немає відміток за день','Не вдалося завантажити журнал','Останні 200 відміток.','Картку зчитано','Початок зміни','Початок перерви','Кінець перерви','Кінець зміни','Дата'],
 en:['NFC breaks','Off: start and end only','Track, keep paid','Track and deduct','Save mode','For future shifts. No need to rewrite the card.','Tap journal','Show','No entries on that date','The journal did not load','Showing the latest 200 entries.','Card read','Start shift','Start break','End break','End shift','Date'],
} as const;
const eventIndex={'verified-tap':11,start:12,'break-start':13,'break-end':14,end:15} as const;
type Entry={membershipId:string;at:number;name:string;event:keyof typeof eventIndex};
type Journal={cardId:string;day:string;more:boolean;items:Entry[]};
export function StationaryBreakSettings({config,language,busy,cardId,save,read}:{config:CardBreakConfig;language:string;busy:boolean;cardId:string;
 save:(mode:CardBreakConfig['mode'],revision:number)=>void;read:(day:string,signal:AbortSignal)=>Promise<unknown>}){
 const w=words[language.split('-')[0] as keyof typeof words]??words.en,id=useId();
 const zone=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Warsaw',year:'numeric',month:'2-digit',day:'2-digit'});
 const time=new Intl.DateTimeFormat(language,{timeZone:'Europe/Warsaw',hour:'2-digit',minute:'2-digit',second:'2-digit'});
 const [day,setDay]=useState(()=>zone.format(new Date())),[mode,M]=useState(config.mode),[journal,J]=useState<Journal>(),[state,S]=useState<'idle'|'loading'|'ready'|'error'>('idle');
 const current=useRef<AbortController|undefined>(undefined);
 useEffect(()=>M(config.mode),[config.mode,config.revision]);
 useEffect(()=>()=>current.current?.abort(),[]);
 function chooseDay(value:string){current.current?.abort();current.current=undefined;J(undefined);S('idle');setDay(value)}
 async function show(){
  if(!day||current.current)return;
  const controller=new AbortController();current.current=controller;S('loading');J(undefined);
  try{
   const v=await read(day,AbortSignal.any([controller.signal,AbortSignal.timeout(10000)])) as Journal;
   if(controller.signal.aborted)return;
   if(v?.cardId!==cardId||v.day!==day||typeof v.more!=='boolean'||!Array.isArray(v.items)||v.items.length>200||
    v.items.some(x=>!Object.hasOwn(eventIndex,x.event)||typeof x.name!=='string'||!Number.isSafeInteger(x.at)||zone.format(new Date(x.at))!==day))throw Error();
   J(v);S('ready');
  }catch{if(!controller.signal.aborted)S('error')}
  finally{if(current.current===controller)current.current=undefined}
 }
 return <div className="notice-box">
  <label className="field-label">{w[0]}<select value={mode} disabled={busy} onChange={e=>M(e.target.value as CardBreakConfig['mode'])}>
   <option value="legacy">{w[1]}</option><option value="track-paid">{w[2]}</option><option value="deduct-unpaid">{w[3]}</option>
  </select></label>
  <button type="button" className="button button--outline button--small" disabled={busy||config.mode===mode} onClick={()=>save(mode,config.revision)}>{w[4]}</button>
  <p>{w[5]}</p>
  <details onToggle={e=>{if(!e.currentTarget.open){current.current?.abort();current.current=undefined;J(undefined);S('idle')}}}><summary>{w[6]}</summary>
   <div className="form-actions"><label className="field-label">{w[16]}<input id={id} type="date" value={day} onChange={e=>chooseDay(e.target.value)}/></label>
   <button type="button" className="button button--outline button--small" disabled={!day||state==='loading'} onClick={()=>void show()}>{w[7]}</button></div>
   {state==='error'&&<p role="alert">{w[9]}</p>}
   {journal&&!journal.items.length&&<p>{w[8]}</p>}
   {journal?.more&&<p>{w[10]}</p>}
   <ul aria-busy={state==='loading'}>{journal?.items.map((e,i)=><li key={e.membershipId+':'+e.at+':'+e.event+':'+i}>
    <strong>{time.format(new Date(e.at))}</strong> · {e.name} · {w[eventIndex[e.event]]}</li>)}</ul>
  </details>
 </div>;
}

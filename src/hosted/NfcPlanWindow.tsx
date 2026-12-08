import {useEffect,useState} from 'react';

export type PlanWindow={enabled:boolean;earlyMinutes:number;lateMinutes:number};
const copy={
 en:{title:'Compare NFC taps with the schedule',enabled:'Suggest planned times',early:'Minutes before the planned time',late:'Minutes after the planned time',save:'Save NFC window',saved:'NFC window saved.',detail:'An assigned shift is required. This only shows a suggestion; hours and pay are not changed.'},
 pl:{title:'Porównanie odczytów NFC z grafikiem',enabled:'Sugeruj godziny z grafiku',early:'Minuty przed godziną w grafiku',late:'Minuty po godzinie w grafiku',save:'Zapisz zakres NFC',saved:'Zapisano zakres NFC.',detail:'Wymagana jest przypisana zmiana. To tylko sugestia, bez zmiany godzin ani wynagrodzenia.'},
 ru:{title:'Сравнение отметок NFC с графиком',enabled:'Предлагать время по графику',early:'Минут до времени по графику',late:'Минут после времени по графику',save:'Сохранить диапазон NFC',saved:'Диапазон NFC сохранён.',detail:'Нужна назначенная смена. Это только подсказка: часы в табеле и оплата не меняются.'},
 uk:{title:'Порівняння відміток NFC із графіком',enabled:'Пропонувати час за графіком',early:'Хвилин до часу за графіком',late:'Хвилин після часу за графіком',save:'Зберегти діапазон NFC',saved:'Діапазон NFC збережено.',detail:'Потрібна призначена зміна. Це лише підказка: години в табелі й оплата не змінюються.'}
} as const;
const minutes=(value:string)=>/^\d{1,2}$/.test(value)&&Number(value)<=60;
export function NfcPlanWindow({value,language,busy,onSave}:{value:PlanWindow;language:string;busy:boolean;onSave:(next:PlanWindow,saved:string)=>void}){
 const c=copy[language.split('-')[0] as keyof typeof copy]??copy.en;
 const [enabled,E]=useState(value.enabled),[early,A]=useState(String(value.earlyMinutes)),[late,B]=useState(String(value.lateMinutes));
 useEffect(()=>{E(value.enabled);A(String(value.earlyMinutes));B(String(value.lateMinutes))},[value.enabled,value.earlyMinutes,value.lateMinutes]);
 const valid=minutes(early)&&minutes(late);
 const changed=value.enabled!==enabled||value.earlyMinutes!==Number(early)||value.lateMinutes!==Number(late);
 return <fieldset disabled={busy}><legend>{c.title}</legend><p className="muted-copy">{c.detail}</p>
  <label><input type="checkbox" checked={enabled} onChange={e=>E(e.target.checked)}/> {c.enabled}</label>
  <label className="field-label">{c.early}<input type="number" min={0} max={60} step={1} value={early} disabled={!enabled}
   onKeyDown={e=>{if(e.key==='Enter')e.preventDefault()}} onChange={e=>A(e.target.value)}/></label>
  <label className="field-label">{c.late}<input type="number" min={0} max={60} step={1} value={late} disabled={!enabled}
   onKeyDown={e=>{if(e.key==='Enter')e.preventDefault()}} onChange={e=>B(e.target.value)}/></label>
  <button type="button" className="button button--outline" disabled={!valid||!changed}
   onClick={()=>onSave({enabled,earlyMinutes:Number(early),lateMinutes:Number(late)},c.saved)}>{c.save}</button>
 </fieldset>;
}

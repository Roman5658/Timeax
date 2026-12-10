import {useEffect,useId,useRef,useState,type FormEvent} from 'react';
import {getSiteSheetPayrollCopy} from './site-sheet-payroll-scope';
import {payslipsCall,parsePayslips} from './payslips';
import {loadPayEstimateSettings} from './pay-estimate-settings';
import {payslipCents} from './payroll-simple';
import {factoryDraftHasDatedRates,factoryReceiptGrossRate,factoryReceiptPayrollGroup,saveFactoryReceiptGrossRate,type ReceiptPayrollRead,type ReceiptPayrollScope} from './factory-receipt-payroll-rate';

const copy={
 pl:{title:'Stawka do paska wynagrodzenia',pending:'Najpierw zatwierdź otrzymaną ewidencję. Potem możesz wpisać stawkę pracownika bez wychodzenia z ewidencji.',scope:'Stawka dotyczy tylko rozliczenia wybranego pracownika w tej ewidencji. Nie zmienia stawek na inne okresy i nie wysyła paska.',worker:'Pracownik',rate:'Stawka brutto (PLN/h)',save:'Zapisz w szkicu',saved:'Zapisano stawkę w szkicu. Pasek nie został wysłany.',loading:'Wczytywanie danych do rozliczenia…',off:'Najpierw włącz przygotowanie pasków wynagrodzeń.',empty:'Tu nie ma szkiców dostępnych do edycji. Przypisane księgowemu i wystawione dokumenty pozostają bez zmian.',error:'Nie udało się potwierdzić zapisu. Sprawdź najnowszy stan przed ponowną próbą.',reload:'Odśwież dane rozliczenia',close:'Zwiń stawkę',work:'Pracownik'},
 ru:{title:'Ставка для расчётки',pending:'Сначала подтвердите полученный табель. Затем ставку работника можно внести прямо здесь.',scope:'Ставка применяется только к расчётке выбранного работника по этому табелю. Другие ставки не меняются, расчётка не отправляется.',worker:'Работник',rate:'Ставка брутто (PLN/ч)',save:'Сохранить в черновик',saved:'Ставка сохранена в черновике. Расчётка не отправлена.',loading:'Загружаем данные расчёта…',off:'Сначала включите подготовку расчётных листков.',empty:'В этом табеле нет черновиков, доступных для правки. Выданные расчётки и черновики у бухгалтера не меняются.',error:'Не удалось подтвердить сохранение. Проверьте текущее состояние расчёта перед новой попыткой.',reload:'Обновить данные расчёта',close:'Свернуть ставку',work:'Работник'},
 uk:{title:'Ставка для розрахункового листка',pending:'Спочатку підтвердьте отриманий табель. Потім ставку працівника можна внести тут.',scope:'Ставка діє лише для розрахунку вибраного працівника за цим табелем. Інші ставки не змінюються, листок не надсилається.',worker:'Працівник',rate:'Ставка брутто (PLN/год)',save:'Зберегти в чернетку',saved:'Ставку збережено в чернетці. Листок не надіслано.',loading:'Завантажуємо дані розрахунку…',off:'Спочатку увімкніть підготовку розрахункових листків.',empty:'У цьому табелі немає чернеток, доступних для редагування. Виданий листок і чернетки у бухгалтера не змінюються.',error:'Не вдалося підтвердити збереження. Перед новою спробою перевірте поточний стан розрахунку.',reload:'Оновити дані розрахунку',close:'Згорнути ставку',work:'Працівник'},
 en:{title:'Rate for the payslip',pending:'Approve the received timesheet first. Then you can enter the worker’s rate here.',scope:'The rate applies only to the selected worker’s payslip for this timesheet. It does not change other rates or send the payslip.',worker:'Worker',rate:'Gross hourly rate (PLN/h)',save:'Save to draft',saved:'The rate was saved to the draft. No payslip was sent.',loading:'Loading payroll data…',off:'Enable payslip preparation first.',empty:'There are no editable drafts here. Issued payslips and drafts assigned to an accountant stay unchanged.',error:'Could not confirm the save. Check the latest payroll state before trying again.',reload:'Refresh payroll data',close:'Collapse rate',work:'Worker'}
} as const;

async function read(organizationId:string,signal:AbortSignal):Promise<ReceiptPayrollRead>{
 const [value,defaults]=await Promise.all([
  payslipsCall(organizationId,'context',undefined,signal),
  loadPayEstimateSettings(organizationId,signal)
 ]);
 return {context:parsePayslips(value,organizationId),defaults};
}

export function FactoryReceiptPayrollRatePanel({organizationId,receiptId,snapshot,month,workerIds,agencyApproval,busy=false,language,onSavingChange}:ReceiptPayrollScope&{
 agencyApproval?:'pending'|'approved'|null;busy?:boolean;language:string;onSavingChange?:(saving:boolean)=>void;
}){
 const scope:ReceiptPayrollScope=month!==undefined?{organizationId,month,workerIds}:{organizationId,receiptId,snapshot};
 const id=useId(),c=copy[language.split('-')[0] as keyof typeof copy]??copy.en;
 const scopedCopy=getSiteSheetPayrollCopy(language),workerKey=workerIds?.join(',');
 const [open,setOpen]=useState(false),[revision,reload]=useState(0),[displayed,setDisplayed]=useState<ReceiptPayrollRead>();
 const [workerId,select]=useState(''),[rate,setRate]=useState(''),[state,setState]=useState<'idle'|'loading'|'saving'|'saved'|'error'>('idle');
 const writer=useRef<AbortController|null>(null);
 useEffect(()=>()=>writer.current?.abort(),[organizationId,month,receiptId,workerKey]);
 useEffect(()=>{
  if(!open||agencyApproval==='pending')return;
  const controller=new AbortController();
  setDisplayed(undefined);setState('loading');
  void read(organizationId,AbortSignal.any([controller.signal,AbortSignal.timeout(10000)])).then(data=>{
   if(controller.signal.aborted)return;
   setDisplayed(data);select('');setRate('');setState('idle');
  }).catch(()=>{if(!controller.signal.aborted)setState('error')});
  return()=>controller.abort();
 },[open,revision,organizationId,receiptId,month,workerKey,agencyApproval]);
 if(agencyApproval==='pending')return <p className="muted-copy">{c.pending}</p>;
 const group=displayed&&factoryReceiptPayrollGroup(scope,displayed.context);
 const target=group?.targets.find(t=>t.source.workerKey===workerId)??group?.targets[0];
 const selected=target?.source.workerKey??'';
 const shown=target&&displayed?(workerId===selected?rate:factoryReceiptGrossRate(displayed,target)):'';
 const parsed=payslipCents(shown),dated=factoryDraftHasDatedRates(target);
 const datedHint=({ru:'В черновике уже есть ставки по датам. Изменить их можно в самом черновике.',pl:'Szkic ma już stawki według dat. Zmień je w szkicu.',uk:'У чернетці вже є ставки за датами. Змінити їх можна в самій чернетці.',en:'The draft already has rates by date. Edit them in the draft.'} as const)[language.split('-')[0] as 'ru'|'pl'|'uk'|'en']??'Edit dated rates in the draft.';
 const inProgress=state==='saving';
 const disabled=busy||inProgress||state==='error'||displayed?.context.settings?.enabled!==true;

 async function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  if(disabled||dated||writer.current||!displayed||!target||parsed===undefined||parsed<=0||parsed>1000000)return;
  const controller=new AbortController();writer.current=controller;setState('saving');onSavingChange?.(true);
  try{
   const fresh=await read(organizationId,AbortSignal.any([controller.signal,AbortSignal.timeout(10000)]));
   const status=await saveFactoryReceiptGrossRate(scope,displayed,fresh,selected,shown,
    (action,body)=>payslipsCall(organizationId,action,body,AbortSignal.any([controller.signal,AbortSignal.timeout(12000)])));
   if(controller.signal.aborted)return;
   if(status!=='saved'){setState('error');return}
   // A second edit must start from the newly verified draft revision.
   const latest=await read(organizationId,AbortSignal.any([controller.signal,AbortSignal.timeout(10000)]));
   if(controller.signal.aborted)return;
   const stored=factoryReceiptPayrollGroup(scope,latest.context)?.targets.find(t=>t.source.workerKey===selected)?.draft?.calculation;
   if(stored?.mode!=='gross-rate'||stored.amountCents!==parsed){setState('error');return}
   setDisplayed(latest);select(selected);setRate((parsed/100).toFixed(2));setState('saved');
  }catch{if(!controller.signal.aborted)setState('error')}
  finally{if(writer.current===controller)writer.current=null;onSavingChange?.(false)}
 }
 return <section className="notice-box timecards-row" aria-busy={state==='loading'||inProgress}>
  <button type="button" className="button button--outline" aria-expanded={open} aria-controls={id} disabled={busy||inProgress}
   onClick={()=>setOpen(!open)}>{open?c.close:month===undefined?c.title:scopedCopy.monthRate}</button>
  <div id={id} hidden={!open}>
   <p>{month===undefined?c.scope:scopedCopy.rateScope}</p>
   {state==='loading'&&<p role="status">{c.loading}</p>}
   {displayed&&displayed.context.settings?.enabled!==true&&<p role="status">{c.off}</p>}
   {displayed?.context.settings?.enabled===true&&!target&&state!=='error'&&<p role="status">{c.empty}</p>}
   {target&&<form className="form-actions" onSubmit={submit}>
    <label className="field-label">{c.worker}<select value={selected} disabled={disabled}
     onChange={event=>{const chosen=group?.targets.find(t=>t.source.workerKey===event.target.value);if(chosen&&displayed){select(chosen.source.workerKey);setRate(factoryReceiptGrossRate(displayed,chosen));setState('idle')}}}>
     {group?.targets.map(t=><option key={t.source.workerKey} value={t.source.workerKey}>{t.source.workerLabel?.name||t.source.workerName||c.work} · {t.source.workerLabel?.reference||t.source.workerKey.slice(-8)}</option>)}
    </select></label>
    {dated?<p role="status">{datedHint}</p>:<><label className="field-label">{c.rate}<input inputMode="decimal" maxLength={10} required value={shown} disabled={disabled}
     onChange={event=>{select(selected);setRate(event.target.value);setState('idle')}}/></label>
    <button className="button button--primary" disabled={disabled||parsed===undefined||parsed<=0||parsed>1000000}>{c.save}</button></>}
   </form>}
   {state==='saved'&&<p role="status">{c.saved}</p>}
   {state==='error'&&<><p role="alert">{c.error}</p><button className="button button--outline" type="button" disabled={busy}
     onClick={()=>reload(v=>v+1)}>{c.reload}</button></>}
  </div>
 </section>;
}

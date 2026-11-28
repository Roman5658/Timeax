import {Fragment,useId,useMemo,useState} from 'react';
import {useTranslation} from 'react-i18next';
import {minutesLabel} from './timecards';
import {timecardBreakLabel,timecardTotals,timecardWorkerGroups,type TimecardReport,type ReportRow} from './timecard-document';
import {agencyTimecardsCopy} from './agency-timecards-copy';
import {estimatesForRows,type PayEstimates,type TimecardRateOverride} from './agency-pay-estimate';
import {AgencyBookDrawer} from './AgencyBookDrawer';
import {TimecardRateEditor} from './TimecardRateEditor';
import {payEstimateCopy} from './pay-estimate-copy';
import {EMPTY_MONTH_CELL,timecardMonth} from './timecard-calendar';
import '../styles/hosted-monthly-timecard.css';

type Props={snapshot:TimecardReport;membershipId?:string;sent?:boolean;estimates?:PayEstimates;actionBusy?:boolean;onRateChange?:(workerId:string,month:string,rate:TimecardRateOverride|undefined)=>void};
export function MonthlyTimecardTable({snapshot,membershipId,sent=false,estimates,onRateChange,actionBusy}:Props){
 const {t,i18n}=useTranslation(),mt=(key:string)=>t('monthlyTimesheets.'+key),tt=(key:string)=>t('timecards.'+key);
 const disclosureId=useId(),[open,setOpen]=useState<string[]>([]),[view,setView]=useState<'sheet'|'workers'|'month'>('sheet');
 const [day,setDay]=useState(''),[selectedMonth,setMonth]=useState(snapshot.dateFrom.slice(0,7)),[page,setPage]=useState(0);
 const [edit,setEdit]=useState<{workerId:string;month?:string}>();
 const language=i18n.resolvedLanguage||'pl',copy=agencyTimecardsCopy(language),payCopy=payEstimateCopy(language);
 const rows=useMemo(()=>membershipId?snapshot.rows.filter(r=>r.membershipId===membershipId):snapshot.rows,[snapshot,membershipId]);
 const editable=useMemo(()=>new Map(snapshot.source==='internal-live'&&estimates&&onRateChange
  ?estimatesForRows(rows,estimates).map(person=>[person.workerId,person.months] as const):[]),[rows,snapshot.source,estimates,onRateChange]);
 const shownEstimates=useMemo(()=>new Map(estimates?estimatesForRows(rows,estimates).map(p=>[p.workerId,p.months] as const):[]),[rows,estimates]);
 const money=new Intl.NumberFormat(language,{style:'currency',currency:'PLN'});
 const wage=(m:import('./agency-pay-estimate').PayEstimateMonth|undefined)=>m?.netCents!==undefined?money.format(m.netCents/100)+' netto':m?.hourlyBaseCents!==undefined?money.format(m.hourlyBaseCents/100)+' brutto':'–';
 const totals=timecardTotals(rows);
 const groups=timecardWorkerGroups(rows,t('memberNames.historicalMissing'),t('memberNames.reference'),language);
 const received=snapshot.status==='received',preview=snapshot.status==='preview';
 const absences=preview?snapshot.absences?.filter(a=>!membershipId||a.membershipId===membershipId):undefined;
 const absenceById=new Map<string,NonNullable<typeof absences>>();
 const nameById=new Map(groups.map(g=>[g.id,g.name]));
 for(const a of absences??[]){
  const previous=absenceById.get(a.membershipId);if(previous)previous.push(a);else absenceById.set(a.membershipId,[a]);
  if(!nameById.has(a.membershipId)){nameById.set(a.membershipId,a.name);groups.push({id:a.membershipId,name:a.name,rows:[],totals:timecardTotals([])})}
 }
 const status=received?t(sent?'factoryHours.sent':'factoryHours.received'):preview?copy.preview:tt('archived');
 const date=new Intl.DateTimeFormat(language,{dateStyle:'medium',timeZone:'UTC'});
 const weekday=new Intl.DateTimeFormat(language,{weekday:'long',timeZone:'UTC'});
 const when=(d:string)=>new Date(d+'T12:00:00.000Z');
 const breaks={breakUnreported:t('workflow.breakReport.notReported'),breakNotTaken:t('breaks.notTaken'),breakPaid:t('workflow.breakReport.paidChoice'),breakUnpaid:t('workflow.breakReport.unpaidChoice')};
 const headers=[mt('workers'),mt('shifts'),mt('gross'),mt('breaks'),mt('paid'),preview?copy.reportedAbsences:mt('absences')];
 const paid=membershipId?totals.paidMinutes:snapshot.paidMinutes;
 const summary=[groups.length,totals.shiftCount,minutesLabel(totals.grossMinutes),minutesLabel(totals.breakMinutes),minutesLabel(paid),absences?.length??'—'];
 const rowStatus=(r:ReportRow)=>preview&&r.liveState?tt(r.liveState):status;
 const rowTone=(r:ReportRow)=>preview&&r.liveState!=='archived'?'check':'ready';
 const totalTitle=preview?copy.previewTotal:mt('productionTotal');
 const dateFilter=day>=snapshot.dateFrom&&day<=snapshot.dateTo?day:'';
 const firstMonth=snapshot.dateFrom.slice(0,7),lastMonth=snapshot.dateTo.slice(0,7);
 const month=/^\d{4}-(0[1-9]|1[0-2])$/.test(selectedMonth)&&selectedMonth>=firstMonth&&selectedMonth<=lastMonth?selectedMonth:firstMonth;
 const dayRows=dateFilter?rows.filter(row=>row.data.localDate===dateFilter):rows;
 const dayTotals=dateFilter?timecardTotals(dayRows):totals;
 const sheetRows=[...dayRows.map(row=>({kind:'shift' as const,row,day:row.data.localDate,id:row.id})),
  ...(absences??[]).flatMap(row=>row.ranges.filter(range=>!dateFilter||range.from<=dateFilter&&dateFilter<=range.to).map(range=>({kind:'absence' as const,row:{...row,dateFrom:dateFilter||range.from,dateTo:dateFilter||range.to},day:dateFilter||range.from,id:row.id+':'+range.from})))]
  .sort((a,b)=>a.day.localeCompare(b.day)||a.id.localeCompare(b.id));
 const monthData=view==='month'?timecardMonth(month,snapshot.dateFrom,snapshot.dateTo,rows,absences??[],nameById,language):undefined;
 const pageSize=view==='sheet'?60:25,itemCount=view==='sheet'?sheetRows.length:view==='workers'?groups.length:monthData?.workers.length??0;
 const pageCount=Math.ceil(itemCount/pageSize),currentPage=Math.min(page,Math.max(0,pageCount-1)),offset=currentPage*pageSize;
 const selectView=(next:typeof view)=>{setView(next);setPage(0)};
 function editableName(workerId:string,name:string|undefined,preferredMonth?:string){
  if(!editable.get(workerId)?.length)return name;
  return <button type="button" className="monthly-worker-toggle hosted-timecard-rate-link" title={payCopy.editRate} aria-haspopup="dialog"
   disabled={actionBusy} onClick={()=>setEdit({workerId,month:preferredMonth})}>{name}</button>;
 }
 const editMonths=edit?editable.get(edit.workerId):undefined;
 const editValue=editMonths?.find(m=>m.month===edit?.month)??editMonths?.[0];
 return <section className="monthly-timesheet-panel hosted-monthly-timecard" aria-label={mt('title')}>
  <div className="panel-heading monthly-timesheet-heading">
   <div><span className="eyebrow">{received?snapshot.factoryName+' · ':''}{snapshot.worksiteName}</span>
    <p>{snapshot.dateFrom} – {snapshot.dateTo} · {snapshot.timeZone}</p></div>
   <span className={'monthly-lifecycle monthly-lifecycle--'+(received?'sent':preview?'progress':'success')}>{status}</span>
  </div>
  <div className="monthly-summary-grid">
   {headers.map((title,i)=><div key={title}><span>{title}</span><strong>{summary[i]}</strong></div>)}
  </div>
  <p className="monthly-method-note">{preview?(absences===undefined?copy.absenceUnavailable:copy.onlyReports):copy.notInSnapshot}</p>
  <div className="form-actions" role="group" aria-label={mt('title')}>
   <button type="button" aria-pressed={view==='sheet'} className={'button button--small '+(view==='sheet'?'button--primary':'button--outline')} onClick={()=>selectView('sheet')}>{copy.byDay}</button>
   <button type="button" aria-pressed={view==='workers'} className={'button button--small '+(view==='workers'?'button--primary':'button--outline')} onClick={()=>selectView('workers')}>{copy.workerView}</button>
   <button type="button" aria-pressed={view==='month'} className={'button button--small '+(view==='month'?'button--primary':'button--outline')} onClick={()=>selectView('month')}>{copy.monthView}</button>
  </div>
  {view==='sheet'&&<div className="form-actions hosted-timecard-date">
   <label className="field-label">{copy.showDay}<input type="date" value={dateFilter} min={snapshot.dateFrom} max={snapshot.dateTo} onChange={e=>{setDay(e.target.value);setPage(0)}}/></label>
   {dateFilter&&<button className="button button--outline button--small" type="button" onClick={()=>{setDay('');setPage(0)}}>{copy.allDaysView}</button>}
  </div>}
  {view==='sheet'?<div className="monthly-worker-table-wrap hosted-timesheet-grid" tabIndex={0} role="region" aria-label={copy.sheetView}>
   <table className="monthly-worker-table"><thead><tr>
    {[tt('date'),t('exports.colWeekday'),tt('workerRef'),copy.site,tt('start'),tt('end'),mt('gross'),mt('breaks'),mt('paid'),mt('recordStatus.title'),tt('comment')].map((label,i)=><th key={i} scope="col">{label}</th>)}
   </tr></thead><tbody>
    {sheetRows.slice(offset,offset+pageSize).map(entry=>{
     const dateAt=when(entry.day);
     if(entry.kind==='absence'){const a=entry.row;return <tr className="hosted-timesheet-grid__absence" key={'absence:'+entry.id}>
      <td>{date.format(dateAt)}{a.dateTo!==a.dateFrom?' – '+date.format(when(a.dateTo)):''}</td><td>{a.dateFrom===a.dateTo?weekday.format(dateAt):'—'}</td>
      <td>{editableName(a.membershipId,a.name,entry.day.slice(0,7))}</td><td>{a.worksiteName}</td><td>—</td><td>—</td><td>—</td><td>—</td><td>—</td>
      <td><span className="monthly-record-tag monthly-record-tag--absence">{copy.reportedAbsences}</span></td><td></td>
     </tr>}
     const row=entry.row as ReportRow,d=row.data;
     return <tr className="hosted-timesheet-grid__shift" key={'shift:'+row.id}>
      <td>{date.format(dateAt)}</td><td>{weekday.format(dateAt)}</td><td>{editableName(row.membershipId,nameById.get(row.membershipId),entry.day.slice(0,7))}</td><td>{row.worksiteName??snapshot.worksiteName}</td>
      <td>{d.startTime}</td><td>{d.endTime}</td><td>{minutesLabel(d.grossMinutes)}</td>
      <td>{d.breakStatus==='taken'&&d.breakMinutes>0?minutesLabel(d.breakMinutes)+' · ':''}{timecardBreakLabel(d,breaks)}</td>
      <td><strong>{minutesLabel(d.paidMinutes)}</strong></td>
      <td><span className={'monthly-record-tag monthly-record-tag--'+rowTone(row)}>{rowStatus(row)}</span></td><td>{d.comment}</td>
     </tr>
    })}
    {!sheetRows.length&&<tr><td colSpan={11}>{mt('noRecords')}</td></tr>}
   </tbody><tfoot><tr>
    <th scope="row" colSpan={6}>{totalTitle}</th>
    <td>{minutesLabel(dayTotals.grossMinutes)}</td><td>{minutesLabel(dayTotals.breakMinutes)}</td><td>{minutesLabel(dateFilter?dayTotals.paidMinutes:paid)}</td><td colSpan={2}>{status}</td>
   </tr></tfoot></table>
  </div>:view==='workers'?<div className="monthly-worker-table-wrap" tabIndex={0} role="region" aria-label={copy.workerView}>
   <table className="monthly-worker-table"><thead><tr>
    <th scope="col">{tt('workerRef')}</th>{headers.slice(1).map(title=><th scope="col" key={title}>{title}</th>)}<th scope="col">{mt('recordStatus.title')}</th>
   </tr></thead><tbody>
    {groups.slice(offset,offset+pageSize).map(person=>{
      const expanded=membershipId?!open.includes(person.id):open.includes(person.id);
      const rowId=disclosureId+'-'+person.id,ownAbsence=absenceById.get(person.id)??[];
      return <Fragment key={person.id}>
       <tr className="monthly-worker-row"><th scope="row">
        {editable.has(person.id)&&<div>{editableName(person.id,person.name)}</div>}
        <button type="button" className="monthly-worker-toggle" aria-expanded={expanded} aria-controls={expanded?rowId:undefined}
         onClick={()=>setOpen(ids=>ids.includes(person.id)?ids.filter(id=>id!==person.id):[...ids,person.id])}>{editable.has(person.id)?mt('shifts'):person.name}</button>
       </th>
        <td>{person.totals.shiftCount}</td><td>{minutesLabel(person.totals.grossMinutes)}</td><td>{minutesLabel(person.totals.breakMinutes)}</td>
        <td><strong>{minutesLabel(person.totals.paidMinutes)}</strong></td><td>{absences?ownAbsence.length:'—'}</td>
        <td><span className={'monthly-record-tag monthly-record-tag--'+(preview?'check':'ready')}>{status}</span></td>
       </tr>
       {expanded&&<tr className="monthly-worker-detail" id={rowId}><td colSpan={7}>
        <div className="monthly-record-list">{person.rows.map(row=>{
         const d=row.data,day=when(d.localDate);
         const notice=timecardBreakLabel(d,breaks);
         return <article className="monthly-record monthly-record--shift" key={'shift:'+row.id}>
          <div className="monthly-record-head"><strong>{date.format(day)} · {weekday.format(day)}</strong>
           <span className={'monthly-record-tag monthly-record-tag--'+rowTone(row)}>{rowStatus(row)}</span></div>
          <div className="monthly-record-facts">
           {preview&&row.worksiteName&&<span>{copy.site}: {row.worksiteName}</span>}
           <span>{mt('shift')}: {d.startTime} – {d.endTime}</span><span>{mt('gross')}: {minutesLabel(d.grossMinutes)}</span>
           <span>{mt('breaks')}: {notice}{d.breakStatus==='taken'&&d.breakMinutes>0?' · '+minutesLabel(d.breakMinutes):''}</span>
           <strong>{mt('paid')}: {minutesLabel(d.paidMinutes)}</strong>
          </div>{d.comment&&<p className="monthly-record-comment">{d.comment}</p>}
         </article>
        })}{ownAbsence.map(a=><article className="monthly-record monthly-record--absence" key={'absence:'+a.id}>
          <span className="monthly-record-tag monthly-record-tag--absence">{copy.reportedAbsences}</span><p>{a.ranges.map(r=>r.from===r.to?r.from:r.from+' – '+r.to).join(', ')} · {a.worksiteName}</p>
         </article>)}</div>
       </td></tr>}
      </Fragment>
    })}
    {!groups.length&&<tr><td colSpan={7}>{mt('noRecords')}</td></tr>}
   </tbody><tfoot><tr>
    <th scope="row">{totalTitle}</th>{summary.slice(1).map((value,i)=><td key={i}>{value}</td>)}<td>{status}</td>
   </tr></tfoot></table>
  </div>:monthData&&<>
   <div className="form-actions hosted-timecard-date">
    <label className="field-label">{copy.showMonth}<input type="month" value={month} min={firstMonth} max={lastMonth} disabled={firstMonth===lastMonth} onChange={e=>{setMonth(e.target.value);setPage(0)}}/></label>
   </div>
   <p className="monthly-method-note">{copy.calendarScope}</p>
   {!monthData.workers.length?<p>{mt('noRecords')}</p>:<div className="monthly-worker-table-wrap hosted-timecard-month" tabIndex={0} role="region" aria-label={copy.monthView}>
    <table className="monthly-worker-table"><thead><tr>
     <th scope="col">{tt('workerRef')}</th>
     {monthData.days.map((d,i)=><th scope="col" key={d.day} title={weekday.format(when(d.day))}
      data-weekend={d.weekend||undefined} data-outside={!d.inScope||undefined}>{i+1}</th>)}
     <th scope="col">{copy.monthTotal}</th>
     {shownEstimates.size>0&&<><th scope="col">{payCopy.rate}</th><th scope="col">{payCopy.title}</th></>}
    </tr></thead><tbody>
     {monthData.workers.slice(offset,offset+pageSize).map(person=><tr key={person.id}>
      <th scope="row">{editableName(person.id,person.name,month)}</th>
      {monthData.days.map(d=>{
       const cell=person.cells.get(d.day)??EMPTY_MONTH_CELL;
       const tone=cell.absent&&cell.shifts?'overlap':cell.absent?'absence':cell.shifts?'shift':undefined;
       const label=!d.inScope?copy.outOfRange:cell.shifts?(minutesLabel(cell.minutes)+(cell.absent?' · '+copy.absenceCell:'')):cell.absent?copy.absenceCell:copy.noEntries;
       return <td key={d.day} data-weekend={d.weekend||undefined} data-outside={!d.inScope||undefined} data-tone={tone} title={label}>
        <span>{cell.shifts?minutesLabel(cell.minutes):'–'}{cell.absent&&<sup aria-hidden="true">*</sup>}</span>
        {cell.absent&&<span className="sr-only"> {copy.absenceCell}</span>}
       </td>
      })}
      <td><strong>{minutesLabel(person.total)}</strong></td>
      {shownEstimates.size>0&&(()=>{const m=shownEstimates.get(person.id)?.find(x=>x.month===month);return <><td>{m?.rateCents!==undefined?money.format(m.rateCents/100)+' / h '+(m.basis==='net'?'netto':'brutto'):'–'}</td><td>{wage(m)}</td></>})()}
     </tr>)}
    </tbody><tfoot><tr>
     <th scope="row">{copy.monthTotal}</th>
     {monthData.days.map(d=><td key={d.day} data-weekend={d.weekend||undefined} data-outside={!d.inScope||undefined}>
      {monthData.totals.has(d.day)?minutesLabel(monthData.totals.get(d.day)!):'–'}</td>)}
     <td><strong>{minutesLabel(monthData.total)}</strong></td>
     {shownEstimates.size>0&&(()=>{const amounts=monthData.workers.filter(x=>x.total>0).map(p=>shownEstimates.get(p.id)?.find(x=>x.month===month));const complete=amounts.length>0&&amounts.every(m=>m?.netCents!==undefined);const gross=amounts.length>0&&amounts.every(m=>m?.basis==='gross'&&m.hourlyBaseCents!==undefined);return <><td></td><td><strong>{complete?money.format(amounts.reduce((n,m)=>n+m!.netCents!,0)/100)+' netto':gross?money.format(amounts.reduce((n,m)=>n+m!.hourlyBaseCents!,0)/100)+' brutto':'–'}</strong></td></>})()}
    </tr></tfoot></table>
   </div>}
   {absences?.length? <p className="monthly-method-note">* {copy.absenceCell}</p>:null}
  </>}
  {pageCount>1&&<div className="form-actions" role="group" aria-label={mt('title')}>
   <button type="button" className="button button--outline button--small" disabled={currentPage===0} onClick={()=>setPage(currentPage-1)}>{copy.previous}</button>
   <span role="status">{offset+1}–{Math.min(offset+pageSize,itemCount)} / {itemCount}</span>
   <button type="button" className="button button--outline button--small" disabled={currentPage+1===pageCount} onClick={()=>setPage(currentPage+1)}>{copy.next}</button>
  </div>}
  {edit&&editMonths&&editValue&&onRateChange&&<AgencyBookDrawer centered title={nameById.get(edit.workerId)??payCopy.worker}
   closeLabel={tt('close')} busy={actionBusy} onClose={()=>setEdit(undefined)}>
   <h3>{payCopy.editRate}</h3>
   {editMonths.length>1?<label className="field-label">{payCopy.month}<select value={editValue.month} disabled={actionBusy}
    onChange={e=>setEdit({workerId:edit.workerId,month:e.target.value})}>
    {editMonths.map(m=><option key={m.month} value={m.month}>{m.month}</option>)}
   </select></label>:<p>{payCopy.month}: {editValue.month}</p>}
   <TimecardRateEditor key={edit.workerId+':'+editValue.month} workerId={edit.workerId} value={editValue} disabled={!!actionBusy}
    immediate onChange={rate=>onRateChange(edit.workerId,editValue.month,rate)} onDismiss={()=>setEdit(undefined)}/>
  </AgencyBookDrawer>}
  {shownEstimates.size>0&&<p className="monthly-method-note">{payCopy.private}</p>}
  {editable.size>0&&[...editable.values()].some(months=>months.some(m=>m.override))&&<p className="monthly-method-note" role="status">{payCopy.override}</p>}
 </section>;
}

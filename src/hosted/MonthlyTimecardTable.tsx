import {receivedWageWords,type ReceiptWagePreview} from './received-wage-preview';
import {ShiftEntryTiming} from './ShiftEntryTiming';
import {shiftDayCopy,shiftDayMarks,type ShiftDayMark} from './shift-day-marks';
import {ShiftDayBadge} from './ShiftDayBadge';
import {Fragment,useId,useMemo,useState,type ReactNode} from 'react';
import {useTranslation} from 'react-i18next';
import {minutesLabel} from './timecards';
import {factoryReviewLabel,isFactoryRowChecked,timecardBreakLabel,timecardTotals,timecardWorkerGroups,type TimecardReport,type ReportRow} from './timecard-document';
import {agencyTimecardsCopy} from './agency-timecards-copy';
import {archiveAmountsLabels,type IssuedArchiveAmounts} from './issued-archive-amounts';
import {estimatesForRows,type PayEstimates,type PayEstimateMonth} from './agency-pay-estimate';
import {payEstimateCopy} from './pay-estimate-copy';
import {EMPTY_MONTH_CELL,timecardMonth} from './timecard-calendar';
import {factoryMonthlyCopy} from './factory-monthly-copy';
import '../styles/hosted-monthly-timecard.css';

type Props={receiptPreview?:ReceiptWagePreview;shiftMarks?:ReadonlyMap<string,ShiftDayMark>;snapshot:TimecardReport;membershipId?:string;sent?:boolean;estimates?:PayEstimates;issuedArchiveAmounts?:IssuedArchiveAmounts;actionBusy?:boolean;workerPay?:boolean;scopeManaged?:boolean;renderRowActions?:(row:ReportRow)=>ReactNode;onEditPay?:(workerId:string,name:string,month:string)=>void};
export function MonthlyTimecardTable({snapshot,membershipId,receiptPreview,sent=false,estimates,issuedArchiveAmounts,workerPay,onEditPay,actionBusy,shiftMarks,scopeManaged=false,renderRowActions}:Props){
 const {t,i18n}=useTranslation(),mt=(key:string)=>t('monthlyTimesheets.'+key),tt=(key:string)=>t('timecards.'+key);
 const disclosureId=useId(),[open,setOpen]=useState<string[]>([]),[view,setView]=useState<'sheet'|'workers'|'month'>(workerPay?'workers':'sheet');
 const [day,setDay]=useState(''),[selectedMonth,setMonth]=useState(snapshot.dateFrom.slice(0,7)),[page,setPage]=useState(0);
 const language=i18n.resolvedLanguage||'pl',copy=agencyTimecardsCopy(language),payCopy=payEstimateCopy(language);
 const rows=useMemo(()=>membershipId?snapshot.rows.filter(r=>r.membershipId===membershipId):snapshot.rows,[snapshot,membershipId]);
 const reportMarks=useMemo(()=>shiftDayMarks(rows,row=>row.membershipId),[rows]);
 const marks=shiftMarks??reportMarks;
 const shownEstimates=useMemo(()=>new Map(estimates?estimatesForRows(rows,estimates).map(p=>[p.workerId,p.months] as const):[]),[rows,estimates]);
 const money=new Intl.NumberFormat(language,{style:'currency',currency:'PLN'});
 const issued=!sent&&!scopeManaged&&issuedArchiveAmounts?.archive===snapshot?issuedArchiveAmounts.amounts:undefined;
 const [,issuedGross,issuedNet]=archiveAmountsLabels(language);
 const issuedHeaders=<><th scope="col">{issuedGross}</th><th scope="col">{issuedNet}</th></>;
 const issuedCells=(id:string)=>{const a=issued?.get(id);return <><td>{a?money.format(a.gross/100):''}</td><td>{a?money.format(a.net/100):''}</td></>};
 const wage=(m:PayEstimateMonth|undefined)=>m?.netCents!==undefined?money.format(m.netCents/100)+' netto':m?.hourlyBaseCents!==undefined?money.format(m.hourlyBaseCents/100)+' brutto':'–';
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
 const factoryMonthly=snapshot.source==='factory-monthly',review=factoryMonthlyCopy(language);
 const reviewStatus=(values:readonly ReportRow[])=>factoryReviewLabel(values,review);
 const status=received?t(sent?'factoryHours.sent':'factoryHours.received'):factoryMonthly?reviewStatus(rows):preview?copy.preview:tt('archived');
 const date=new Intl.DateTimeFormat(language,{dateStyle:'medium',timeZone:'UTC'});
 const weekday=new Intl.DateTimeFormat(language,{weekday:'long',timeZone:'UTC'});
 const when=(d:string)=>new Date(d+'T12:00:00.000Z');
 const breaks={breakUnreported:t('workflow.breakReport.notReported'),breakNotTaken:t('breaks.notTaken'),breakPaid:t('workflow.breakReport.paidChoice'),breakUnpaid:t('workflow.breakReport.unpaidChoice')};
 const headers=[mt('workers'),mt('shifts'),mt('gross'),mt('breaks'),mt('paid'),preview?copy.reportedAbsences:mt('absences')];
 const paid=membershipId?totals.paidMinutes:snapshot.paidMinutes;
 const summary=[groups.length,totals.shiftCount,minutesLabel(totals.grossMinutes),minutesLabel(totals.breakMinutes),minutesLabel(paid),absences?.length??'—'];
 const rowStatus=(r:ReportRow)=>factoryMonthly?reviewStatus([r]):preview&&r.liveState?tt(r.liveState):status;
 const rowTone=(r:ReportRow)=>factoryMonthly?(isFactoryRowChecked(r)?'ready':'check'):preview&&r.liveState!=='archived'?'check':'ready';
 const totalTitle=preview?copy.previewTotal:mt('productionTotal');
 const dateFilter=!scopeManaged&&day>=snapshot.dateFrom&&day<=snapshot.dateTo?day:'';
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
 const columns=(workerPay?9:7)+(issued?2:0);
 const receiptWords=receivedWageWords(language);
 const receiptTotals=!sent&&receiptPreview?.snapshot===snapshot?groups.flatMap(person=>{
  const amount=receiptPreview.byWorker.get(person.id);
  return amount&&amount.paidMinutes===person.totals.paidMinutes?[{person,amount}]:[];
 }):[];

 const rateText=(m:PayEstimateMonth|undefined)=>m?.rateCents!==undefined?money.format(m.rateCents/100)+' / h '+(m.basis==='net'?'netto':'brutto'):'—';
 function editPayButton(workerId:string,name:string,preferredMonth:string){
  return onEditPay?<button type="button" className="button button--outline button--small" aria-haspopup="dialog"
   disabled={actionBusy} onClick={()=>onEditPay(workerId,name,preferredMonth)}>{tt('editWorkerPay')}</button>:null;
 }
 function workerPayCells(workerId:string,name:string,selected?:string){
  const months=shownEstimates.get(workerId)?.filter(m=>!selected||m.month===selected)??[];
  const render=(m:PayEstimateMonth)=><div key={m.month}>{months.length>1&&<small>{m.month}: </small>}<strong>{wage(m)}</strong>
   {m.netCents===undefined&&<small style={{display:'block'}}>{payCopy[m.status]}</small>}</div>;
  return <><td>{months.length?months.map(m=><div key={m.month}>{months.length>1&&<small>{m.month}: </small>}{rateText(m)}</div>):'—'}
   {editPayButton(workerId,name,selected??months[0]?.month??firstMonth)}</td>
   <td>{months.length?months.map(render):'—'}</td></>;
 }
 return <section className="monthly-timesheet-panel hosted-monthly-timecard" aria-label={mt('title')}>
  <div className="panel-heading monthly-timesheet-heading">
   <div><span className="eyebrow">{received?snapshot.factoryName+' · ':''}{snapshot.worksiteName}</span>
    <p>{snapshot.dateFrom} – {snapshot.dateTo} · {snapshot.timeZone}</p></div>
   <span className={'monthly-lifecycle monthly-lifecycle--'+(received?'sent':preview?'progress':'success')}>{status}</span>
  </div>
  <div className="monthly-summary-grid">
   {headers.map((title,i)=><div key={title}><span>{title}</span><strong>{summary[i]}</strong></div>)}
  </div>
  {!scopeManaged&&<p className="monthly-method-note">{factoryMonthly?review.hint:preview?(absences===undefined?copy.absenceUnavailable:copy.onlyReports):copy.notInSnapshot}</p>}
  {!!receiptTotals.length&&<section aria-label={receiptWords[0]}>
   <h3>{receiptWords[0]}</h3>
   <div className="monthly-worker-table-wrap">
    <table className="monthly-worker-table">
     <thead><tr>{[receiptWords[2],receiptWords[3],receiptWords[6],receiptWords[7]].map(label=><th key={label} scope="col">{label}</th>)}</tr></thead>
     <tbody>{receiptTotals.map(({person,amount})=><tr key={person.id}><th scope="row">{person.name}</th>
      <td>{minutesLabel(amount.paidMinutes)}</td><td>{money.format(amount.grossCents/100)}</td>
      <td><strong>{amount.netCents===undefined?'—':money.format(amount.netCents/100)}</strong></td></tr>)}</tbody>
    </table>
   </div>
  </section>}
  <div className="form-actions" role="group" aria-label={mt('title')}>
   <button type="button" aria-pressed={view==='sheet'} className={'button button--small '+(view==='sheet'?'button--primary':'button--outline')} onClick={()=>selectView('sheet')}>{copy.byDay}</button>
   <button type="button" aria-pressed={view==='workers'} className={'button button--small '+(view==='workers'?'button--primary':'button--outline')} onClick={()=>selectView('workers')}>{copy.workerView}</button>
   <button type="button" aria-pressed={view==='month'} className={'button button--small '+(view==='month'?'button--primary':'button--outline')} onClick={()=>selectView('month')}>{copy.monthView}</button>
  </div>
  {view==='sheet'&&!scopeManaged&&<div className="form-actions hosted-timecard-date">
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
      <td>{a.name}</td><td>{a.worksiteName}</td><td>—</td><td>—</td><td>—</td><td>—</td><td>—</td>
      <td><span className="monthly-record-tag monthly-record-tag--absence">{copy.reportedAbsences}</span></td><td></td>
     </tr>}
     const row=entry.row as ReportRow,d=row.data;
     return <tr className="hosted-timesheet-grid__shift" key={'shift:'+row.id}>
      <td>{date.format(dateAt)}</td><td>{weekday.format(dateAt)}</td><td>{nameById.get(row.membershipId)}<ShiftDayBadge mark={marks.get(row.id)} language={language}/></td><td>{row.worksiteName??snapshot.worksiteName}</td>
      <td>{d.startTime}</td><td>{d.endTime}</td><td>{minutesLabel(d.grossMinutes)}</td>
      <td>{d.breakStatus==='taken'&&d.breakMinutes>0?minutesLabel(d.breakMinutes)+' · ':''}{timecardBreakLabel(d,breaks)}</td>
      <td><strong>{minutesLabel(d.paidMinutes)}</strong></td>
      <td><span className={'monthly-record-tag monthly-record-tag--'+rowTone(row)}>{rowStatus(row)}</span> <ShiftEntryTiming value={d.entryTiming} language={language}/></td><td>{d.comment}{renderRowActions?.(row)}</td>
     </tr>
    })}
    {!sheetRows.length&&<tr><td colSpan={11}>{mt('noRecords')}</td></tr>}
   </tbody><tfoot><tr>
    <th scope="row" colSpan={6}>{totalTitle}</th>
    <td>{minutesLabel(dayTotals.grossMinutes)}</td><td>{minutesLabel(dayTotals.breakMinutes)}</td><td>{minutesLabel(dateFilter?dayTotals.paidMinutes:paid)}</td><td colSpan={2}>{status}</td>
   </tr></tfoot></table>
  </div>:view==='workers'?<div className="monthly-worker-table-wrap" tabIndex={0} role="region" aria-label={copy.workerView}>
   <table className="monthly-worker-table"><thead><tr>
    <th scope="col">{tt('workerRef')}</th>{headers.slice(1).map(title=><th scope="col" key={title}>{title}</th>)}{workerPay&&<><th scope="col">{payCopy.rate}</th><th scope="col">{payCopy.title}</th></>}{issued&&issuedHeaders}<th scope="col">{mt('recordStatus.title')}</th>
   </tr></thead><tbody>
    {groups.slice(offset,offset+pageSize).map(person=>{
      const expanded=membershipId?!open.includes(person.id):open.includes(person.id);
      const rowId=disclosureId+'-'+person.id,ownAbsence=absenceById.get(person.id)??[];
      return <Fragment key={person.id}>
       <tr className="monthly-worker-row"><th scope="row">
        <button type="button" className="monthly-worker-toggle" aria-expanded={expanded} aria-controls={expanded?rowId:undefined}
         onClick={()=>setOpen(ids=>ids.includes(person.id)?ids.filter(id=>id!==person.id):[...ids,person.id])}>{person.name}</button>
       </th>
        <td>{person.totals.shiftCount}</td><td>{minutesLabel(person.totals.grossMinutes)}</td><td>{minutesLabel(person.totals.breakMinutes)}</td>
        <td><strong>{minutesLabel(person.totals.paidMinutes)}</strong></td><td>{absences?ownAbsence.length:'—'}</td>{workerPay&&workerPayCells(person.id,person.name)}{issued&&issuedCells(person.id)}
        <td><span className={'monthly-record-tag monthly-record-tag--'+(factoryMonthly?(person.rows.every(isFactoryRowChecked)?'ready':'check'):preview?'check':'ready')}>{factoryMonthly?reviewStatus(person.rows):status}</span></td>
       </tr>
       {expanded&&<tr className="monthly-worker-detail" id={rowId}><td colSpan={columns}>
        <div className="monthly-record-list">{person.rows.map(row=>{
         const d=row.data,day=when(d.localDate);
         const notice=timecardBreakLabel(d,breaks);
         return <article className="monthly-record monthly-record--shift" key={'shift:'+row.id}>
          <div className="monthly-record-head"><strong>{date.format(day)} · {weekday.format(day)}</strong>
           <span className={'monthly-record-tag monthly-record-tag--'+rowTone(row)}>{rowStatus(row)}</span> <ShiftEntryTiming value={row.data.entryTiming} language={language}/></div>
          <ShiftDayBadge mark={marks.get(row.id)} language={language}/>
          <div className="monthly-record-facts">
           {preview&&row.worksiteName&&<span>{copy.site}: {row.worksiteName}</span>}
           <span>{mt('shift')}: {d.startTime} – {d.endTime}</span><span>{mt('gross')}: {minutesLabel(d.grossMinutes)}</span>
           <span>{mt('breaks')}: {notice}{d.breakStatus==='taken'&&d.breakMinutes>0?' · '+minutesLabel(d.breakMinutes):''}</span>
           <strong>{mt('paid')}: {minutesLabel(d.paidMinutes)}</strong>
          </div>{d.comment&&<p className="monthly-record-comment">{d.comment}</p>}{renderRowActions?.(row)}
         </article>
        })}{ownAbsence.map(a=><article className="monthly-record monthly-record--absence" key={'absence:'+a.id}>
          <span className="monthly-record-tag monthly-record-tag--absence">{copy.reportedAbsences}</span><p>{a.ranges.map(r=>r.from===r.to?r.from:r.from+' – '+r.to).join(', ')} · {a.worksiteName}</p>
         </article>)}</div>
       </td></tr>}
      </Fragment>
    })}
    {!groups.length&&<tr><td colSpan={columns}>{mt('noRecords')}</td></tr>}
   </tbody><tfoot><tr>
    <th scope="row">{totalTitle}</th>{summary.slice(1).map((value,i)=><td key={i}>{value}</td>)}{workerPay&&<td colSpan={2}></td>}{issued&&<td colSpan={2}></td>}<td>{status}</td>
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
     {workerPay&&<><th scope="col">{payCopy.rate}</th><th scope="col">{payCopy.title}</th></>}{issued&&issuedHeaders}
    </tr></thead><tbody>
     {monthData.workers.slice(offset,offset+pageSize).map(person=><tr key={person.id}>
      <th scope="row">{person.name}</th>
      {monthData.days.map(d=>{
       const cell=person.cells.get(d.day)??EMPTY_MONTH_CELL;
       const tone=cell.absent&&cell.shifts?'overlap':cell.absent?'absence':cell.shifts?'shift':undefined;
       const check=cell.shifts>1?shiftDayCopy(language).check:'';
       const label=!d.inScope?copy.outOfRange:cell.shifts?(minutesLabel(cell.minutes)+(cell.absent?' · '+copy.absenceCell:'')):cell.absent?copy.absenceCell:copy.noEntries;
       return <td key={d.day} data-weekend={d.weekend||undefined} data-outside={!d.inScope||undefined} data-tone={tone} title={[label,check].filter(Boolean).join(' · ')}>
        <span>{cell.shifts?minutesLabel(cell.minutes):'–'}{cell.absent&&<sup aria-hidden="true">*</sup>}</span>
        {check&&<small className="shift-day-count" aria-label={check}>{cell.shifts}</small>}
        {cell.absent&&<span className="sr-only"> {copy.absenceCell}</span>}
       </td>
      })}
      <td><strong>{minutesLabel(person.total)}</strong></td>
      {workerPay&&workerPayCells(person.id,person.name,month)}{issued&&issuedCells(person.id)}
     </tr>)}
    </tbody><tfoot><tr>
     <th scope="row">{copy.monthTotal}</th>
     {monthData.days.map(d=><td key={d.day} data-weekend={d.weekend||undefined} data-outside={!d.inScope||undefined}>
      {monthData.totals.has(d.day)?minutesLabel(monthData.totals.get(d.day)!):'–'}</td>)}
     <td><strong>{minutesLabel(monthData.total)}</strong></td>
     {workerPay&&(()=>{const amounts=monthData.workers.filter(x=>x.total>0).map(p=>shownEstimates.get(p.id)?.find(x=>x.month===month));const complete=amounts.length>0&&amounts.every(m=>m?.netCents!==undefined);const gross=amounts.length>0&&amounts.every(m=>m?.basis==='gross'&&m.hourlyBaseCents!==undefined);return <><td></td><td><strong>{complete?money.format(amounts.reduce((n,m)=>n+m!.netCents!,0)/100)+' netto':gross?money.format(amounts.reduce((n,m)=>n+m!.hourlyBaseCents!,0)/100)+' brutto':'–'}</strong></td></>})()}
     {issued&&<td colSpan={2}></td>}
    </tr></tfoot></table>
   </div>}
   {absences?.length? <p className="monthly-method-note">* {copy.absenceCell}</p>:null}
  </>}
  {pageCount>1&&<div className="form-actions" role="group" aria-label={mt('title')}>
   <button type="button" className="button button--outline button--small" disabled={currentPage===0} onClick={()=>setPage(currentPage-1)}>{copy.previous}</button>
   <span role="status">{offset+1}–{Math.min(offset+pageSize,itemCount)} / {itemCount}</span>
   <button type="button" className="button button--outline button--small" disabled={currentPage+1===pageCount} onClick={()=>setPage(currentPage+1)}>{copy.next}</button>
  </div>}
  {workerPay&&<p className="monthly-method-note">{payCopy.private}</p>}
 </section>;
}

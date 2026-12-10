import {isFactoryRowChecked,timecardTotals,type FactoryMonthlyReport} from './timecard-document.ts';

export type FactoryProduction={id:string;name:string};
export type FactoryProductionReadScope={siteIds:readonly string[];workerIds:readonly string[];workersNarrowed:boolean;report:FactoryMonthlyReport};
export function factoryReportProductions(report:FactoryMonthlyReport,locale='pl'):FactoryProduction[]{
 const known=new Map<string,string>();
 for(const row of [...report.rows,...report.provisionalRows,...(report.absences??[])]){
  const id=row.worksiteId??report.worksiteId,name=row.worksiteName??(report.worksiteId===id?report.worksiteName:'');
  if(id&&name&&!known.has(id))known.set(id,name);
 }
 return [...known].map(([id,name])=>({id,name})).sort((a,b)=>a.name.localeCompare(b.name,locale)||a.id.localeCompare(b.id));
}

export function projectFactoryProductions(report:FactoryMonthlyReport,selection:readonly string[]|null,workerSelection:string|readonly string[]|null=null,locale='pl',selectionTitle=report.worksiteName):FactoryProductionReadScope{
 const choices=selection===null?null:new Set(selection),options=factoryReportProductions(report,locale).filter(s=>!choices||choices.has(s.id));
 const siteIds=options.map(s=>s.id),sites=new Set(siteIds);
 const workers=typeof workerSelection==='string'?(workerSelection?new Set([workerSelection]):null):workerSelection===null?null:new Set(workerSelection);
 const include=(row:{worksiteId?:string;membershipId:string})=>(choices===null||sites.has(row.worksiteId??report.worksiteId))&&(workers===null||workers.has(row.membershipId));
 const rows=report.rows.filter(include),provisionalRows=report.provisionalRows.filter(include),absences=report.absences?.filter(include);
 // Keep pending-only workers in the server save scope, but omit them from the finished export roster.
 const workerIds=[...new Set([...rows,...provisionalRows].map(r=>r.membershipId))].sort();
 const roster=new Set([...rows.map(r=>r.membershipId),...(absences??[]).map(r=>r.membershipId)]);
 const {paidMinutes,grossMinutes}=timecardTotals(rows);
 return {siteIds,workerIds,workersNarrowed:workers!==null,report:{...report,
  worksiteId:choices===null?report.worksiteId:options.length===1?options[0].id:'',
  worksiteName:choices===null?report.worksiteName:options.length===1?options[0].name:selectionTitle,
  rows,provisionalRows,absences,exportRoster:report.exportRoster?.filter(worker=>roster.has(worker.id)),
  paidMinutes,grossMinutes,checkedCount:rows.filter(isFactoryRowChecked).length,
 }};
}

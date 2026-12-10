import type {OwnPreview,OwnContext} from './own-staff';
import {timecardTotals,timecardRowOrder,type OwnFactoryTimecardReport} from './timecard-document.ts';
export function ownFactoryTimecard(data:OwnPreview,scope:Pick<OwnContext,'organizationId'|'workers'|'sites'>,status:OwnFactoryTimecardReport['status'],allSites:string):OwnFactoryTimecardReport|undefined{
 if(data.organizationId!==scope.organizationId||!/^20\d\d-(0[1-9]|1[0-2])$/.test(data.month)||!data.rows.length)return;
 const roster=new Map(scope.workers.map(w=>[w.id,w])),sites=new Map(scope.sites.map(s=>[s.id,s.name]));
 const ids=new Set<string>(),selected=new Set<string>(),rows:OwnFactoryTimecardReport['rows']=[];
 for(const row of data.rows){
  if(row.organizationId!==data.organizationId||ids.has(row.id)||!data.workerIds.includes(row.membershipId)||status==='preview'&&!sites.has(row.worksiteId)||row.status==='cancelled')return;
  ids.add(row.id);selected.add(row.worksiteId);
  const name=roster.get(row.membershipId)?.name??null;
  rows.push({id:row.id,membershipId:row.membershipId,worksiteId:row.worksiteId,worksiteName:sites.get(row.worksiteId),revision:row.revision,
   data:row.data,workerLabel:{name,reference:null,revision:null,source:'factory-own'}});
 }
 const [y,m]=data.month.split('-').map(Number),last=new Date(Date.UTC(y,m,0)).getUTCDate();
 const worksiteId=selected.size===1?[...selected][0]:'';
 const totals=timecardTotals(rows);if(totals.paidMinutes!==data.paidMinutes||totals.grossMinutes!==data.grossMinutes)return;
 return {source:'factory-own',status,organizationId:data.organizationId,worksiteId,worksiteName:sites.get(worksiteId)??allSites,
  dateFrom:data.month+'-01',dateTo:data.month+'-'+String(last).padStart(2,'0'),timeZone:'Europe/Warsaw',...totals,rows:rows.sort(timecardRowOrder)};
}

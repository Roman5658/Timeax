import type {FactoryHoursContext} from './factory-timecards';
type Row=FactoryHoursContext['assignments'][number];
export type WorkerDirectoryGroup={id:string;name:string;people:number;rows:Row[]};
export function groupFactoryAgencyWorkers(assignments:readonly Row[],factoryId:string,siteIds:ReadonlySet<string>,locale:string,now=Date.now()){
 const grouped=new Map<string,{name:string;rows:Map<string,Row>}>();
 for(const a of assignments){
  if(a.agencyId===factoryId||!siteIds.has(a.worksiteId)||typeof a.agencyName!=='string'||!a.agencyName.trim()||a.validFrom!=null&&!(Date.parse(a.validFrom)<=now)||a.validUntil!=null&&!(Date.parse(a.validUntil)>now))continue;
  const item=grouped.get(a.agencyId)??{name:a.agencyName,rows:new Map<string,Row>()};
  item.rows.set(a.worksiteId+':'+a.membershipId,a);grouped.set(a.agencyId,item);
 }
 return [...grouped].map(([id,{name,rows}]):WorkerDirectoryGroup=>({
  id,name,people:new Set([...rows.values()].map(r=>r.membershipId)).size,rows:[...rows.values()]
 })).sort((a,b)=>a.name.localeCompare(b.name,locale)||a.id.localeCompare(b.id));
}

import type {TimecardContext} from './timecards.ts';
import type {FactoryHoursContext} from './factory-timecards.ts';

export type WorkerShiftSite={id:string;name:string;source:'internal'|'factory';enabled:boolean};

export function resolveWorkerShiftAssignment({organizationId,membershipId,internal,factory,internalKnown,factoryKnown}:{
 organizationId:string;membershipId:string;internal?:TimecardContext;factory?:FactoryHoursContext;
 internalKnown:boolean;factoryKnown:boolean;
}):{state:'ready';sites:WorkerShiftSite[]}|{state:'unknown'|'unassigned'|'disabled'}{
 if(!internalKnown||!factoryKnown)return {state:'unknown'};
 const exact=(c:{organizationId:string;membershipId:string;role:string})=>c.role==='worker'&&c.organizationId===organizationId&&c.membershipId===membershipId;
 if(internal&&!exact(internal)||factory&&!exact(factory))return {state:'unknown'};
 const assigned=new Map<string,WorkerShiftSite>();
 for(const s of internal?.worksites??[]){
  if(assigned.has(s.id))return {state:'unknown'};
  assigned.set(s.id,{id:s.id,name:s.name,source:'internal',enabled:s.manualEntry===true});
 }
 for(const a of factory?.assignments??[]){
  if(a.membershipId!==membershipId||a.agencyId!==organizationId)continue;
  const site=factory?.sites.find(s=>s.id===a.worksiteId);
  if(!site||assigned.has(a.worksiteId))return {state:'unknown'};
  assigned.set(site.id,{id:site.id,name:site.name,source:'factory',enabled:site.mode==='self'});
 }
 if(assigned.size===0)return {state:'unassigned'};
 const sites=[...assigned.values()];
 return sites.some(entry=>entry.enabled)?{state:'ready',sites}:{state:'disabled'};
}

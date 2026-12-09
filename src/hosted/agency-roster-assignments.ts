export type WorkAssignment={worksiteId:string;startsAt:string;endsAt?:string|null};
type InternalPlacement=WorkAssignment&{membershipId:string;organizationId:string;state:string};
type FactoryPlacement=WorkAssignment&{membershipId:string;agencyId:string;state:string};

export function agencyRosterAssignments(
 organizationId:string, internalSiteIds:ReadonlySet<string>, factorySiteIds:ReadonlySet<string>,
 internal:readonly InternalPlacement[], factory:readonly FactoryPlacement[],
){
 const byWorker=new Map<string,WorkAssignment[]>();
 const add=(a:WorkAssignment&{membershipId:string})=>{
  const rows=byWorker.get(a.membershipId)??[];
  rows.push(a);byWorker.set(a.membershipId,rows);
 };
 for(const a of internal)if(a.organizationId===organizationId&&a.state==='active'&&internalSiteIds.has(a.worksiteId))add(a);
 for(const a of factory)if(a.agencyId===organizationId&&a.state==='approved'&&factorySiteIds.has(a.worksiteId))add(a);
 return byWorker;
}

export function matchesAgencyRosterSite(assignments:readonly WorkAssignment[],filter:string,allSourcesReady:boolean){
 if(!filter)return true;
 return filter==='none'?allSourcesReady&&assignments.length===0:assignments.some(a=>a.worksiteId===filter);
}

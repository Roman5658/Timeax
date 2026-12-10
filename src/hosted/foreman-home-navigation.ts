import type {WorkspaceAccess} from './workspace-access';

export function foremanHomeLinks(access:WorkspaceAccess, selectedSite?:string){
 const base='/workspace/'+access.organization.id;
 const sites=access.worksites;
 const site=sites.find(s=>s.id===selectedSite)?.id??(sites.length===1?sites[0].id:undefined);
 const href=(section:string,params:Record<string,string>={},hash='')=>{
  const query=new URLSearchParams(site?{...params,site}:params).toString();
  return base+'/'+section+(query?'?'+query:'')+hash;
 };
 return {
  attendance:href('factory-timecards',{view:'attendance'},'#factory-attendance'),
  timekeeping:href('factory-timecards'),
  timesheets:href('timesheets'),
  workers:href('workers'),
  schedule:href('schedule'),
 };
}

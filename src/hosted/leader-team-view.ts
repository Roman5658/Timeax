import {needsForemanReview} from './factory-worker-notice-domain.ts';
export type LeaderTeamWorker={membershipId:string;organizationName:string;accepted:boolean;folderId:string|null};
export type LeaderTeamFolder={id:string;name:string};

export function leaderReviewCounts(rows:{worksite_id:string;membership_id:string;state:string;sent:boolean;reviewRequest?:unknown;data?:{nfcTaps?:unknown}}[],siteId:string){
 const counts=new Map<string,number>();
 for(const row of rows)if(row.worksite_id===siteId&&needsForemanReview(row))counts.set(row.membership_id,(counts.get(row.membership_id)??0)+1);
 return counts;
}

export function visibleLeaderTeam(folders:LeaderTeamFolder[],workers:LeaderTeamWorker[],query:string,label:(id:string)=>string){
 const term=query.trim().toLocaleLowerCase();
 const owned=workers.filter(w=>w.accepted);
 const unassigned=workers.filter(w=>!w.accepted);
 const matches=(w:LeaderTeamWorker)=>!term||[label(w.membershipId),w.organizationName].some(value=>value.toLocaleLowerCase().includes(term));
 const grouped=new Map(folders.map(f=>[f.id,[] as LeaderTeamWorker[]]));
 const withoutFolder:LeaderTeamWorker[]=[];
 for(const worker of owned){
  if(!matches(worker))continue;
  const group=worker.folderId?grouped.get(worker.folderId):undefined;
  if(group)group.push(worker);else withoutFolder.push(worker);
 }
 const groups=folders.map(folder=>({...folder,workers:grouped.get(folder.id)??[]})).filter(f=>!term||f.workers.length);
 return {ownCount:owned.length,availableCount:unassigned.length,withoutFolder,groups,available:unassigned.filter(matches),
  matchesOwned:withoutFolder.length+groups.reduce((n,f)=>n+f.workers.length,0)};
}

// Name candidates come from the already role-scoped member directory. The server
// intersects them with the current worksite and team; candidates are never rendered.
export function rosterPage(query:string,after:string|null,matchingNames:readonly string[]){
 const term=query.trim().slice(0,80);
 const names=term?[...new Set(matchingNames)].filter(id=>after===null||id>after).sort():[];
 const matches=names.slice(0,100);
 return {after,query:term,matches,through:names.length>100?matches[99]:null};
}

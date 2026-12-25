const id=(v:unknown)=>typeof v==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v);
export type TeamBadge={organizationId:string;membershipId:string;role:string;unread:number;keys:string[]};
export function validTeamBadge(v:Record<string,unknown>,org:string,member?:string):v is TeamBadge{
 return v.organizationId===org&&id(v.membershipId)&&(!member||v.membershipId===member)
  &&['worker','agency_admin','team_leader','accountant','factory_admin'].includes(String(v.role))
  &&typeof v.unread==='number'&&Number.isSafeInteger(v.unread)&&v.unread>=0
  &&Array.isArray(v.keys)&&v.keys.length<=v.unread&&new Set(v.keys).size===v.keys.length
  &&v.keys.every(k=>typeof k==='string'&&/^(team-message-|team-notice-)[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(k));
}

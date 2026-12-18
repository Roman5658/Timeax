export function factoryOwnSeatEstimate(setup,organizationId,membershipId,now){
 if(!setup||!organizationId||!membershipId||!Number.isFinite(now)||
  !Array.isArray(setup.memberships)||!Array.isArray(setup.worksites)||!Array.isArray(setup.assignments)||
  !setup.memberships.some(m=>m.id===membershipId&&m.organizationId===organizationId&&m.kind==='factory'&&m.role==='factory_admin'))return null;
 const sites=new Set(setup.worksites.filter(s=>s.ownerKind==='factory'&&s.ownerId===organizationId&&s.organizationId===organizationId&&s.role==='factory_admin').map(s=>s.id));
 const workers=new Set();
 for(const a of setup.assignments){
  if(a.organizationId!==organizationId||a.role!=='worker'||a.state!=='active'||!sites.has(a.worksiteId))continue;
  const start=Date.parse(a.startsAt),end=a.endsAt?Date.parse(a.endsAt):Infinity;
  if(!a.membershipId||!Number.isFinite(start)||Number.isNaN(end))return null;
  if(start<=now&&now<end)workers.add(a.membershipId);
 }
 return workers.size;
}

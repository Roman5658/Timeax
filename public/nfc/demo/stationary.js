// Synthetic stationary-tag fixture. No persistence, networking or production keys.
export const sites=Object.freeze({
 alpha:Object.freeze({agency:'Agencja A',production:'Zakład Alfa',worker:'Jan A.'}),
 beta:Object.freeze({agency:'Agencja B',production:'Zakład Alfa',worker:'Jan B.'}),
 gamma:Object.freeze({agency:'Agencja A',production:'Zakład Beta',worker:'Ewa A.'}),
});
export function createStationaryRehearsal(now=Date.now){
 const tags=new Map(),offers=new Map(),running=new Map(),completed=new Map();
 let label=0,revision=0;
 const known=scope=>Object.hasOwn(sites,scope);
 const current=scope=>{
  const offer=offers.get(scope);
  if(offer&&(now()>=offer.expiresAt||tags.get(scope)!==offer.tag)){offers.delete(scope);return null}
  return offer??null;
 };
 function bind(scope){
  if(!known(scope))return null;
  const tag='DEMO-'+String(++label).padStart(3,'0');
  tags.set(scope,tag);offers.delete(scope);return tag;
 }
 function disable(scope){offers.delete(scope);return tags.delete(scope)}
 function tap(assignment,tag){
  if(!known(assignment)||current(assignment)||!tag||tags.get(assignment)!==tag)return null;
  const offer=Object.freeze({id:++revision,tag,scope:assignment,action:running.has(assignment)?'end':'start',expiresAt:now()+12000});
  offers.set(assignment,offer);
  return offer;
 }
 function record(assignment,offerId){
  const offer=current(assignment);
  if(!offer||offer.id!==offerId)return null;
  offers.delete(assignment);
  const at=now();
  if(offer.action==='start'){
   running.set(assignment,at);
   return Object.freeze({action:'start',at});
  }
  const start=running.get(assignment);
  if(start===undefined||at<start)return null;
  const row=Object.freeze({scope:assignment,start,end:at});
  const rows=completed.get(assignment)??[];
  completed.set(assignment,[...rows,row]);running.delete(assignment);
  return Object.freeze({action:'end',at});
 }
 return Object.freeze({bind,disable,tap,record,current,tag:scope=>tags.get(scope)??null,
   cancel:scope=>offers.delete(scope),shift:scope=>({start:running.get(scope)??null,completed:[...(completed.get(scope)??[])]})});
}

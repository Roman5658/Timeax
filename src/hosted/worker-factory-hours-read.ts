import {factoryHoursCall,parseFactoryHours,type FactoryHoursContext} from './factory-timecards.ts';

export class InvalidWorkerFactoryHours extends Error {
 constructor(){super('Invalid worker factory hours');}
}

type BootConsumer='calendar'|'bell';
const startupHandoffMs=1000;
type Flight={
 month?:string;
 controller:AbortController;
 result:Promise<FactoryHoursContext>;
 subscribers:number;
 settled:boolean;
 firstConsumers:Set<BootConsumer>;
 handoffEligible:boolean;
};

// Scoped to a verified cabinet. Only its first two consumers can share one
// settled response, once; refreshes after the initial render use fresh reads.
export function createCabinetHoursReader<Raw>(organizationId:string,membershipId:string,
 load:(org:string,signal:AbortSignal,month?:string)=>Promise<Raw>,
 validate:(value:Raw,month?:string)=>FactoryHoursContext,
 now:()=>number=()=>performance.now(),shareStartupFailure=false){
 let active:Flight|undefined,openHandoff=true,generation=0;
 const changes=new WeakSet<Event>(),started=new Set<BootConsumer>();
 type StartupResult={value:FactoryHoursContext}|{error:unknown};
 let handoff:{from:BootConsumer;month?:string;result:StartupResult;expires:number}|undefined;
 let handoffTimer:ReturnType<typeof setTimeout>|undefined;
 function clearHandoff(){
  clearTimeout(handoffTimer);handoffTimer=undefined;handoff=undefined;
 }
 return {
  organizationId,membershipId,
  clearStartupHandoff:clearHandoff,
  invalidate(event?:Event){
   // Calendar and bell observe the same change; the second listener must not
   // invalidate a fresh request that the first listener already started.
   if(event&&changes.has(event))return;
   if(event)changes.add(event);
   generation++;openHandoff=false;clearHandoff();active=undefined;
  },
  readIfActive(signal:AbortSignal,consumer:BootConsumer,month?:string):Promise<FactoryHoursContext>|undefined{
   // A notice-only poll may share a read already in flight, but must
   // never initiate a new history read just to populate the bell, and
   // never join a read scoped to a different month.
   if(active&&active.month===month||handoff&&handoff.month===month&&!started.has(consumer)&&handoff.from!==consumer&&now()<handoff.expires)return this.read(signal,consumer,month);
  },
  read(signal:AbortSignal,consumer?:BootConsumer,month?:string):Promise<FactoryHoursContext>{
   if(signal.aborted)return Promise.reject(signal.reason);
   const initial=consumer&&!started.has(consumer)?consumer:undefined;
   if(initial)started.add(initial);
   if(handoff){
    const result=initial&&handoff.from!==initial&&handoff.month===month&&now()<handoff.expires?handoff.result:undefined;
    clearHandoff();openHandoff=false;
    const captured=generation;
    if(result)return Promise.resolve().then(()=>{
     signal.throwIfAborted();
     if(generation!==captured)throw new DOMException('Worker factory hours changed','AbortError');
     if('error' in result)throw result.error;
     return result.value;
    });
   }
   if(!active||active.month!==month){
    // A different month never joins the in-flight read; the orphaned
    // flight still settles for its own subscribers.
    const controller=new AbortController(),captured=generation;
    const flight:Flight={
     month,controller,subscribers:0,settled:false,firstConsumers:new Set(),handoffEligible:true,
     result:Promise.resolve().then(async()=>{
      controller.signal.throwIfAborted();
      const share=(result:StartupResult)=>{
       const from=flight.firstConsumers.values().next().value;
       if(!controller.signal.aborted&&generation===captured&&active===flight&&openHandoff&&flight.handoffEligible&&started.size===1&&flight.firstConsumers.size===1&&from){
        handoff={from,month,result,expires:now()+startupHandoffMs};
        handoffTimer=setTimeout(clearHandoff,startupHandoffMs);
       }
      };
      try{
       const raw=await load(organizationId,controller.signal,month);
       controller.signal.throwIfAborted();
       if(generation!==captured)throw new DOMException('Worker factory hours changed','AbortError');
       const context=validate(raw,month);share({value:context});return context;
      }catch(error){
       // A fast cold-start rejection should not produce a second immediate
       // request from the initial sibling. Its later recovery is a fresh read.
       if(shareStartupFailure)share({error});
       throw error;
      }
     }).finally(()=>{
      flight.settled=true;
      if(active===flight)active=undefined;
     }),
    };
    active=flight;
   }
   const flight=active;
   if(initial)flight.firstConsumers.add(initial);else flight.handoffEligible=false;
   flight.subscribers++;
   return new Promise((resolve,reject)=>{
    let finished=false;
    const finish=(deliver:()=>void)=>{
     if(finished)return;
     finished=true;
     signal.removeEventListener('abort',cancel);
     if(initial)flight.firstConsumers.delete(initial);
     if(--flight.subscribers===0&&!flight.settled){
      if(active===flight)active=undefined;
      flight.controller.abort();
     }
     deliver();
    };
    const cancel=()=>finish(()=>reject(signal.reason));
    signal.addEventListener('abort',cancel,{once:true});
    flight.result.then(value=>finish(()=>resolve(value)),error=>finish(()=>reject(error)));
   });
  },
 };
}
export function createWorkerFactoryHoursReader(organizationId:string,membershipId:string,
 load:(org:string,signal:AbortSignal,month?:string)=>Promise<unknown>=(org,signal,month)=>factoryHoursCall(org,'context',undefined,signal,month?{workerMonth:month}:undefined),
 now:()=>number=()=>performance.now()){
 return createCabinetHoursReader(organizationId,membershipId,load,(raw,month)=>{
  let context:FactoryHoursContext;
  try{context=parseFactoryHours(raw,organizationId)}catch{throw new InvalidWorkerFactoryHours();}
  if(context.role!=='worker'||context.membershipId!==membershipId||month!==undefined&&context.scopeMonth!==month)throw new InvalidWorkerFactoryHours();
  return context;
 },now,true);
}
export type WorkerFactoryHoursReader=ReturnType<typeof createWorkerFactoryHoursReader>;

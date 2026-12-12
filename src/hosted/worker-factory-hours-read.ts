import {factoryHoursCall,parseFactoryHours,type FactoryHoursContext} from './factory-timecards.ts';

export class InvalidWorkerFactoryHours extends Error {
 constructor(){super('Invalid worker factory hours');}
}

type BootConsumer='calendar'|'bell';
const startupHandoffMs=1000;
type Flight={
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
 load:(org:string,signal:AbortSignal)=>Promise<Raw>,
 validate:(value:Raw)=>FactoryHoursContext,
 now:()=>number=()=>performance.now()){
 let active:Flight|undefined,openHandoff=true,generation=0;
 const changes=new WeakSet<Event>(),started=new Set<BootConsumer>();
 let handoff:{from:BootConsumer;value:FactoryHoursContext;expires:number}|undefined;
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
  read(signal:AbortSignal,consumer?:BootConsumer):Promise<FactoryHoursContext>{
   if(signal.aborted)return Promise.reject(signal.reason);
   const initial=consumer&&!started.has(consumer)?consumer:undefined;
   if(initial)started.add(initial);
   if(handoff){
    const value=initial&&handoff.from!==initial&&now()<handoff.expires?handoff.value:undefined;
    clearHandoff();openHandoff=false;
    const captured=generation;
    if(value)return Promise.resolve().then(()=>{
     signal.throwIfAborted();
     if(generation!==captured)throw new DOMException('Worker factory hours changed','AbortError');
     return value;
    });
   }
   if(!active){
    const controller=new AbortController(),captured=generation;
    const flight:Flight={
     controller,subscribers:0,settled:false,firstConsumers:new Set(),handoffEligible:true,
     result:Promise.resolve().then(async()=>{
      controller.signal.throwIfAborted();
      const raw=await load(organizationId,controller.signal);
      controller.signal.throwIfAborted();
      if(generation!==captured)throw new DOMException('Worker factory hours changed','AbortError');
      const context=validate(raw);
      const from=flight.firstConsumers.values().next().value;
      if(active===flight&&openHandoff&&flight.handoffEligible&&started.size===1&&flight.firstConsumers.size===1&&from){
       handoff={from,value:context,expires:now()+startupHandoffMs};
       handoffTimer=setTimeout(clearHandoff,startupHandoffMs);
      }
      return context;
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
 load:(org:string,signal:AbortSignal)=>Promise<unknown>=(org,signal)=>factoryHoursCall(org,'context',undefined,signal),
 now:()=>number=()=>performance.now()){
 return createCabinetHoursReader(organizationId,membershipId,load,raw=>{
  let context:FactoryHoursContext;
  try{context=parseFactoryHours(raw,organizationId)}catch{throw new InvalidWorkerFactoryHours();}
  if(context.role!=='worker'||context.membershipId!==membershipId)throw new InvalidWorkerFactoryHours();
  return context;
 },now);
}
export type WorkerFactoryHoursReader=ReturnType<typeof createWorkerFactoryHoursReader>;

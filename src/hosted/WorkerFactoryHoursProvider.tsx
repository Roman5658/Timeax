import {createContext,useContext,useEffect,useMemo,type ReactNode} from 'react';
import {createWorkerFactoryHoursReader,type WorkerFactoryHoursReader} from './worker-factory-hours-read';

const Scope=createContext<WorkerFactoryHoursReader|undefined>(undefined);

export function WorkerFactoryHoursProvider({organizationId,membershipId,children}:{organizationId:string;membershipId:string;children:ReactNode}){
 const reader=useMemo(()=>createWorkerFactoryHoursReader(organizationId,membershipId),[organizationId,membershipId]);
 useEffect(()=>()=>{reader.clearStartupHandoff()},[reader]);
 return <Scope.Provider value={reader}>{children}</Scope.Provider>;
}

export function useWorkerFactoryHoursReader(org:string|undefined,member:string|undefined){
 const reader=useContext(Scope);
 return reader&&reader.organizationId===org&&reader.membershipId===member?reader:undefined;
}

import {createContext,useContext,useEffect,useMemo,type ReactNode} from 'react';
import {createCabinetHoursReader} from './worker-factory-hours-read';
import {readForemanHoursContext} from './foreman-hours-context';

const Scope=createContext<ReturnType<typeof createCabinetHoursReader>|undefined>(undefined);

export function ForemanHoursProvider({organizationId,membershipId,children}:{organizationId:string;membershipId:string;children:ReactNode}){
 const reader=useMemo(()=>createCabinetHoursReader(organizationId,membershipId,
  (org,signal)=>readForemanHoursContext(org,membershipId,undefined,signal),
  // Only the unchanged, role/scope/archive-validated foreman read reaches here.
  value=>value),[organizationId,membershipId]);
 useEffect(()=>()=>{reader.clearStartupHandoff()},[reader]);
 return <Scope.Provider value={reader}>{children}</Scope.Provider>;
}

export function useForemanHoursReader(org:string|undefined,member:string|undefined){
 const reader=useContext(Scope);
 return reader&&reader.organizationId===org&&reader.membershipId===member?reader:undefined;
}

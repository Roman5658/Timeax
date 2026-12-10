import {factoryHoursCall,parseFactoryHours} from './factory-timecards.ts';

export async function readForemanHoursContext(organizationId:string,membershipId:string,month?:string,signal?:AbortSignal){
 const scope=month?{month}:{archive:'none' as const};
 const value=parseFactoryHours(await factoryHoursCall(organizationId,'context',undefined,signal,scope),organizationId);
 if(value.role!=='team_leader'||value.membershipId!==membershipId)throw Error('denied');
 if(month?value.scopeMonth!==month:value.archiveOmitted!==true||value.archive.length!==0)throw Error('unavailable');
 return value;
}

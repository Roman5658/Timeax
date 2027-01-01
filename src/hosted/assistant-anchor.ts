// Anchor buttons in the assistant chat must really open the section, on
// the requested month/day, in the current (or named) cabinet.
export type AssistantAnchor={section?:string;organizationId?:string;month?:string;day?:string};
export function assistantAnchorPath(action:AssistantAnchor,currentOrganizationId:string):string|null{
 if(!action.section)return null;
 const root='/workspace/'+(action.organizationId??currentOrganizationId);
 const params=new URLSearchParams();
 if(action.month&&/^20\d{2}-(0[1-9]|1[0-2])$/.test(action.month))params.set('month',action.month);
 if(action.day&&/^20\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(action.day))params.set('day',action.day);
 const query=params.toString();
 return (action.section==='home'?root:root+'/'+action.section)+(query?'?'+query:'');
}

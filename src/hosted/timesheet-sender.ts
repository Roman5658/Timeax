export function timesheetSenderName(value:unknown){
 return typeof value==='string'&&value.trim().length>0&&value.length<=121&&!/[\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069]/u.test(value)?value:undefined;
}
const names={ru:'Табель отправил',uk:'Табель надіслав',pl:'Ewidencję wysłał(a)',en:'Timesheet sent by'};
export const timesheetSenderLabel=(lang:string)=>names[lang.split('-')[0] as keyof typeof names]??names.en;

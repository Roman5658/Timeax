export type ShiftReviewState='pending'|'approved'|'rejected';
const warsawDate=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Warsaw',year:'numeric',month:'2-digit',day:'2-digit'});
export function shiftReviewDay(day:string,submittedAt:string){
 const stamp=Date.parse(submittedAt);
 if(!Number.isFinite(stamp)||!/^\d{4}-\d{2}-\d{2}$/.test(day))return 'same';
 const submittedDay=warsawDate.format(stamp);
 if(day<submittedDay)return 'past';
 if(day===submittedDay)return 'same';
 const tomorrow=new Date(Date.parse(submittedDay+'T00:00:00Z')+86400000).toISOString().slice(0,10);
 return day===tomorrow?'tomorrow':'future';
}
type Review={id:string;state:ShiftReviewState;submittedAt:string};
export function groupShiftReviews<T extends Review>(requests:readonly T[]){
 const byState:{[S in ShiftReviewState]:T[]}={pending:[],approved:[],rejected:[]};
 for(const item of requests)byState[item.state].push(item);
 for(const group of Object.values(byState))group.sort((a,b)=>Date.parse(b.submittedAt)-Date.parse(a.submittedAt)||a.id.localeCompare(b.id));
 return byState;
}

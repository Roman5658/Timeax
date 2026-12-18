const dateParts=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Warsaw',year:'numeric',month:'2-digit',day:'2-digit'});
const iso=(value:Date)=>value.toISOString().slice(0,10);

export function warsawBillingDate(now=new Date()){
 const parts=Object.fromEntries(dateParts.formatToParts(now).map(p=>[p.type,p.value]));
 return parts.year+'-'+parts.month+'-'+parts.day;
}

export function previewBillingDates(firstPaid:string,discountedMonths:number){
 if(!/^20\d\d-(0[1-9]|1[0-2])-([0-2]\d|3[01])$/.test(firstPaid)||
    !Number.isInteger(discountedMonths)||discountedMonths<1||discountedMonths>36)return;
 const start=new Date(firstPaid+'T00:00:00.000Z');
 if(!Number.isFinite(start.getTime())||iso(start)!==firstPaid)return;
 const monthAt=(offset:number)=>{
  const y=start.getUTCFullYear(),m=start.getUTCMonth()+offset,day=start.getUTCDate();
  const max=new Date(Date.UTC(y,m+1,0)).getUTCDate();
  return new Date(Date.UTC(y,m,Math.min(day,max)));
 };
 const regular=monthAt(discountedMonths),end=new Date(regular.getTime()-86400000);
 return {firstPaid,nextCharge:iso(monthAt(1)),discountThrough:iso(end),regularFrom:iso(regular)};
}

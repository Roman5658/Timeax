const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(x);
export function staffShiftCancelInput(body){
 const keys=['id','worksiteId','revision','operationId','reason','confirmed'];
 if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).length!==keys.length||keys.some(k=>!Object.hasOwn(body,k))
  ||![body.id,body.worksiteId,body.operationId].every(uuid)||!Number.isSafeInteger(body.revision)||body.revision<1||body.revision>999_999_999
  ||body.confirmed!==true||typeof body.reason!=='string'||body.reason.trim().length<2||body.reason.length>500
  ||/[\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069]/u.test(body.reason))return;
 return {...body,reason:body.reason.trim()};
}
export const staffShiftCancelResult=(value,result)=>result?.id===value.id&&result.revision===value.revision+1&&result.cancelled===true;

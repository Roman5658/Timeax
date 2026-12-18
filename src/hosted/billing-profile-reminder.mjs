export const BILLING_PROFILE_SNOOZE_MS=72*60*60*1000;

export function billingReminderKey(organizationId,membershipId){
 return 'timeax:billing-profile-snooze:'+encodeURIComponent(organizationId)+':'+encodeURIComponent(membershipId);
}
export function snoozeUntil(value,now){
 if(typeof value!=='string'||!/^\d+$/.test(value))return 0;
 const until=Number(value);
 return Number.isSafeInteger(until)&&until>now&&until<=now+BILLING_PROFILE_SNOOZE_MS?until:0;
}

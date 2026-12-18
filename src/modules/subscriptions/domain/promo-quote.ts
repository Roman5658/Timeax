import {standardPackages,standardSubscriptionPromoQuote} from './package-pricing.ts';
export type PromoPrice={monthlyGross:number;regularGross:number;paidMonths:3};
export type PromoValidator=(request:{organizationId:string;code:string;baseSeats:number;extraSeats:number},signal:AbortSignal)=>Promise<unknown>;

export function validatedPromoQuote(result:unknown,regularGross:number):PromoPrice|null{
 if(!result||typeof result!=='object')throw new Error('Invalid response');
 const q=result as Record<string,unknown>;
 if(q.state==='invalid')return null;
 if(q.state!=='eligible'||q.percent!==50||q.paidMonths!==3||q.regularGross!==regularGross||
    typeof q.monthlyGross!=='number'||!Number.isSafeInteger(q.monthlyGross)||q.monthlyGross<=0||q.monthlyGross>=regularGross)throw new Error('Invalid quote');
 return {monthlyGross:q.monthlyGross,regularGross,paidMonths:3};
}

const scopedPromoUrl=(organizationId:string)=>'/api/timeax/subscription-promo/'+encodeURIComponent(organizationId);

export async function subscriptionPromoAvailable(organizationId:string,signal:AbortSignal){
 const r=await fetch(scopedPromoUrl(organizationId),{signal,credentials:'same-origin',cache:'no-store',redirect:'error'});
 if(r.status===404||r.status===401||r.status===403)return false;
 if(!r.ok)throw new Error('Unavailable');
 const v=await r.json();
 return v?.available===true&&v.organizationId===organizationId;
}

export const requestSubscriptionPromo:PromoValidator=async ({organizationId,code,baseSeats,extraSeats},signal)=>{
 const r=await fetch(scopedPromoUrl(organizationId),{
  method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',signal,
  headers:{'Content-Type':'application/json'},body:JSON.stringify({code,baseSeats,extraSeats})
 });
 if(!r.ok)throw new Error('Unavailable');
 const result=await r.json();
 if(result?.state==='eligible'){
  const plan=standardPackages.find(p=>p.seats===baseSeats);
  if(!plan||result.organizationId!==organizationId||result.baseSeats!==baseSeats||result.extraSeats!==extraSeats||result.currency!=='PLN')throw new Error('Mismatched quote');
  const expected=standardSubscriptionPromoQuote(plan,extraSeats,50,0);
  if(result.regularGross!==expected.regularGross||result.monthlyGross!==expected.monthlyGross)throw new Error('Mismatched quote');
 }
 return result;
};

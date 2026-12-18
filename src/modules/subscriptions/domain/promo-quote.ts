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

export const requestSubscriptionPromo:PromoValidator=async ({organizationId,code,baseSeats,extraSeats},signal)=>{
 const r=await fetch('/api/timeax/subscription-promo/'+encodeURIComponent(organizationId),{
  method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',signal,
  headers:{'Content-Type':'application/json'},body:JSON.stringify({code,baseSeats,extraSeats})
 });
 if(!r.ok)throw new Error('Unavailable');
 return r.json();
};


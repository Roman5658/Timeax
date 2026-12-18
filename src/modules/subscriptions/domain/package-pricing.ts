export const standardPackages = [
 { seats:30, gross:21900 }, { seats:50, gross:33900 }, { seats:100, gross:59900 },
 { seats:200, gross:104900 }, { seats:500, gross:229900 }, { seats:1000, gross:399900 },
] as const;
export type StandardPackage=(typeof standardPackages)[number];
export const extraSeatGross=490;
export const maxExtraSeats=3;
export const highestStandardSeats=1000;
export const capacityForExtras=(baseSeats:number)=>standardPackages.some(plan=>plan.seats===baseSeats)
 ?Math.min(baseSeats===30?10:maxExtraSeats,highestStandardSeats-baseSeats):0;
export const vatPercent=23;
export function packageTotal(plan:StandardPackage,extras:number){
 if(!standardPackages.includes(plan)||!Number.isInteger(extras)||extras<0||extras>capacityForExtras(plan.seats))throw new RangeError('Invalid package');
 return {seats:plan.seats+extras,gross:plan.gross+extras*extraSeatGross};
}
export function netFromGross(gross:number){return Math.round(gross*100/(100+vatPercent))}
export function parseGross(input:string):number|null{
 const match=/^(\d{1,7})(?:[,.](\d{1,2}))?$/.exec(input.trim());
 if(!match)return null;
 const gross=Number(match[1])*100+Number((match[2]??'').padEnd(2,'0'));
 return gross>=100&&gross<=100000000?gross:null;
}
export function formatPln(gross:number,lang:string){return new Intl.NumberFormat(lang,{style:'currency',currency:'PLN'}).format(gross/100)}

export const subscriptionTrialDays=14;
export const promotionalPaidMonths=3;
export function promotionalGross(gross:number,percent:number,settledPromoMonths:number){
 if(!Number.isSafeInteger(gross)||gross<0||gross>100000000||!Number.isInteger(percent)||percent<1||percent>99||
    !Number.isInteger(settledPromoMonths)||settledPromoMonths<0)throw new RangeError('Invalid promotion');
 return settledPromoMonths>=promotionalPaidMonths?gross:Math.round(gross*(100-percent)/100);
}



export function initialSubscriptionQuote(plan:StandardPackage,extraSeats:number){
 const total=packageTotal(plan,extraSeats);
 return {...total,baseGross:plan.gross,extraSeats,extrasGross:extraSeats*extraSeatGross};
}

// Incremental order against an already paid plan, independent of initial checkout.
// The production caller must obtain this snapshot from verified billing state.
export type ActiveSeatPlan={status:'paid-active';baseSeats:StandardPackage['seats'];extraSeats:number};
export function quoteAdditionalSeats(active:ActiveSeatPlan|null,quantity:number){
 if(!active||active.status!=='paid-active'||!standardPackages.some(p=>p.seats===active.baseSeats)||
   !Number.isInteger(active.extraSeats)||active.extraSeats<0||active.extraSeats>capacityForExtras(active.baseSeats)||
   !Number.isInteger(quantity)||quantity<1||quantity>capacityForExtras(active.baseSeats)-active.extraSeats)return null;
 const plan=standardPackages.find(p=>p.seats===active.baseSeats)!;
 const next=initialSubscriptionQuote(plan,active.extraSeats+quantity);
 return {quantity,extraSeats:next.extraSeats,seats:next.seats,monthlyGross:quantity*extraSeatGross,recurringGross:next.gross};
}


// Compare a selected package (not an active entitlement) against the current scoped roster.
export function capacityAgainstRoster(seats:number,used:number|null){
 if(!Number.isSafeInteger(seats)||seats<1||used===null||!Number.isSafeInteger(used)||used<0)return null;
 return {available:Math.max(0,seats-used),shortfall:Math.max(0,used-seats)};
}

// The promotion affects only the package; every extra seat keeps its full price.
export function standardSubscriptionPromoQuote(plan:StandardPackage,extraSeats:number,discountPercent:number,settledPromoMonths:number){
 const order=initialSubscriptionQuote(plan,extraSeats);
 return {regularGross:order.gross,monthlyGross:promotionalGross(order.baseGross,discountPercent,settledPromoMonths)+order.extrasGross};
}

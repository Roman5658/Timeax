export const standardPackages = [
 { seats:30, gross:21900 }, { seats:50, gross:33900 }, { seats:100, gross:59900 },
 { seats:200, gross:104900 }, { seats:500, gross:229900 }, { seats:1000, gross:399900 },
] as const;
export type StandardPackage=(typeof standardPackages)[number];
export const extraSeatGross=990;
export const maxExtraSeats=3;
export const vatPercent=23;
export function packageTotal(plan:StandardPackage,extras:number){
 if(!standardPackages.includes(plan)||!Number.isInteger(extras)||extras<0||extras>maxExtraSeats)throw new RangeError('Invalid package');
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


export type BuyerProfile={name:string;nip:string;street:string;postalCode:string;city:string;email:string};
export function normalizeBillingProfile(value:unknown):BuyerProfile|null;
export function isPolishNip(value:unknown):boolean;

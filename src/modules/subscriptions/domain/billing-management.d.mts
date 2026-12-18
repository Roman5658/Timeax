export type BillingManagementSnapshot={
 organizationId:string;checkoutAvailable:boolean;phase:'none'|'trial'|'paid'|'expired'|'payment-due';
 seatLimit?:number|null;endsAt?:number|null;autoRenew?:boolean;
};
export type BillingNoticeKind='paymentDue'|'noPlan'|'ending'|'seatLimit'|'seatLow';
export const billingNoticeSnoozeMs:number;
export function billingNotice(input:{organizationId:string;snapshot?:BillingManagementSnapshot|null;used:number|null;now:number}):null|{kind:BillingNoticeKind;action:'checkout'};
export function wantsRecurringPayment(value:unknown):boolean;
export function turnOffRenewal(input:{actor:unknown;contract:unknown;organizationId:string;revision:number;now:number}):{status:'off'|'already-off'|'forbidden'|'conflict';contract?:unknown};

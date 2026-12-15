import {normalizePublicEmail} from './public-email-provider.mjs';

// Call only after resolving the authorized payer and order server-side. This
// produces the recipient snapshot for checkout; it does not charge or send mail.
export function invoiceRecipientForOrder(input,{payerOrganizationId,orderId,beneficiaryOrganizationId}={}){
 const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
 if(![payerOrganizationId,orderId,beneficiaryOrganizationId].every(v=>typeof v==='string'&&uuid.test(v)))throw Error('missing-order-context');
 if(!input||Object.keys(input).length!==1||!Object.hasOwn(input,'invoiceEmail'))throw Error('invalid-invoice-email');
 const invoiceEmail=normalizePublicEmail(input.invoiceEmail);
 if(!invoiceEmail)throw Error('invalid-invoice-email');
 return Object.freeze({orderId,payerOrganizationId,beneficiaryOrganizationId,invoiceEmail});
}

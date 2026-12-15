import {normalizePublicEmail} from './public-email-provider.mjs';

// The email preference changes delivery only. The issuer determines the
// independent duty to issue an invoice (including KSeF where applicable).
export function invoiceRecipientForOrder(input,{payerOrganizationId,orderId,beneficiaryOrganizationId}={}){
 const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
 if(![payerOrganizationId,orderId,beneficiaryOrganizationId].every(v=>typeof v==='string'&&uuid.test(v)))throw Error('missing-order-context');
 if(!input||typeof input!=='object'||Array.isArray(input)||!Object.hasOwn(input,'sendInvoiceEmail')||typeof input.sendInvoiceEmail!=='boolean')throw Error('invalid-invoice-email');
 const sendInvoiceEmail=input.sendInvoiceEmail,context={orderId,payerOrganizationId,beneficiaryOrganizationId};
 if(!sendInvoiceEmail){
  if(Object.keys(input).length!==1)throw Error('invalid-invoice-email');
  return Object.freeze({...context,sendInvoiceEmail:false,invoiceEmail:null});
 }
 if(Object.keys(input).length!==2||!Object.hasOwn(input,'invoiceEmail'))throw Error('invalid-invoice-email');
 const invoiceEmail=normalizePublicEmail(input.invoiceEmail);
 if(!invoiceEmail)throw Error('invalid-invoice-email');
 return Object.freeze({...context,sendInvoiceEmail:true,invoiceEmail});
}

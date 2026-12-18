import test from 'node:test';
import assert from 'node:assert/strict';
import {billingProfileSuggestions,emptyBuyerProfile} from '../src/modules/subscriptions/domain/billing-profile-suggestions.mjs';
import {isPolishNip,normalizeBillingProfile} from '../src/modules/subscriptions/domain/billing-profile.mjs';

const ni='123456780';
const nip=ni+[6,5,7,2,3,4,5,6,7].reduce((sum,w,i)=>sum+w*Number(ni[i]),0)%11;
const own='org-own';
const organization={organizationId:own,name:'Example Agency',nip,registeredAddress:'ul. Przykładowa 12, 87-100 Toruń',
 address:'Warehouse A, 87-111 Place',contactEmail:'invoice@example.test',email:'account@example.test'};

test('agency suggestions use exact owned company, registered address and business email',()=>{
 assert.equal(isPolishNip(nip),true);
 assert.equal(billingProfileSuggestions(organization,'org-other','agency'),null);
 const result=billingProfileSuggestions(organization,own,'agency');
 assert.deepEqual(result,{name:'Example Agency',nip,street:'ul. Przykładowa 12',postalCode:'87-100',city:'Toruń',email:'invoice@example.test'});
 assert.deepEqual(normalizeBillingProfile(result),result);
});

test('factory keeps fields editable without assuming a postcode or personal email',()=>{
 assert.deepEqual(billingProfileSuggestions({...organization,businessAddress:'Unknown factory address'},own,'factory'),
  {...emptyBuyerProfile(),name:'Example Agency',nip});
 assert.deepEqual(billingProfileSuggestions({...organization,businessAddress:'ul. Testowa 4\n87-100 Toruń'},own,'factory'),
  {...emptyBuyerProfile(),name:'Example Agency',nip,street:'ul. Testowa 4',postalCode:'87-100',city:'Toruń'});
});

test('invalid inputs do not become invoice details',()=>{
 const unsafe={...organization,name:'\u202eInvalid text',nip:'1111111111',registeredAddress:'1 street, 01-234 City, 12-345 Other',address:'',
  contactEmail:'not-an-email'};
 assert.deepEqual(billingProfileSuggestions(unsafe,own,'agency'),emptyBuyerProfile());
 assert.equal(billingProfileSuggestions(null,own,'agency'),null);
 assert.equal(billingProfileSuggestions(organization,own,'worker'),null);
});

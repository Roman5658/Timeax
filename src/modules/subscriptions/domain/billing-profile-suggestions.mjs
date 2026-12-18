import {isPolishNip} from './billing-profile.mjs';

export const emptyBuyerProfile=()=>({name:'',nip:'',street:'',postalCode:'',city:'',email:''});
const unsafe=/[\p{Cc}\p{Cs}\p{Cf}]/u;
function clean(v,max){
 if(typeof v!=='string')return '';
 const s=v.trim();
 return s.length<=max&&!unsafe.test(s)?s:'';
}

// Registration stores a free-form address; only split clear Polish street/postcode/city values.
function addressFields(value){
 if(typeof value!=='string')return null;
 const address=value.replace(/\r?\n/g,', ').trim();
 // A postal code must have a separator on both sides, and no competing postal code.
 const matches=[...address.matchAll(/(?:^|[\s,])(\d{2}-\d{3}|\d{5})(?=[\s,]|$)/g)];
 if(matches.length!==1)return null;
 const [{0:token,1:code,index}]=matches;
 const street=clean(address.slice(0,index).replace(/[\s,]+$/g,''),180);
 const city=clean(address.slice(index+token.length).replace(/^[\s,]+/g,''),100);
 if(street.length<2||!city||/[,;]|\b(?:Polska|Poland)\b/i.test(city))return null;
 const digits=code.replace('-','');
 return {street,postalCode:digits.slice(0,2)+'-'+digits.slice(2),city};
}

export function billingProfileSuggestions(value,organizationId,kind){
 if(!value||typeof value!=='object'||Array.isArray(value)||value.organizationId!==organizationId||
    (kind!=='agency'&&kind!=='factory'))return null;
 const name=clean(value.name,180);
 const nip=clean(value.nip,16).replace(/[ -]/g,'');
 const email=kind==='agency'?clean(value.contactEmail,254):'';
 const address=kind==='agency'
  ?(addressFields(value.registeredAddress)??addressFields(value.address))
  :addressFields(value.businessAddress);
 return {...emptyBuyerProfile(),name:name.length>=2?name:'',nip:isPolishNip(nip)?nip:'',
  ...address,email:/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)?email:''};
}

const bounded=(v,min,max)=>typeof v==='string'&&v.trim().length>=min&&v.trim().length<=max&&!/[\p{Cc}\p{Cs}\p{Cf}]/u.test(v);
const keys=['name','nip','street','postalCode','city','email'];
export function isPolishNip(v){
 if(typeof v!=='string'||!/^\d{10}$/.test(v)||/^([0-9])\1+$/.test(v))return false;
 return [6,5,7,2,3,4,5,6,7].reduce((total,weight,i)=>total+weight*Number(v[i]),0)%11===Number(v[9]);
}
export function normalizeBillingProfile(v){
 if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).length!==keys.length||keys.some(k=>!Object.hasOwn(v,k)))return null;
 const {name,nip,street,postalCode,city,email}=v;
 if(!bounded(name,2,180)||!bounded(street,2,180)||!bounded(city,1,100)||!bounded(nip,10,16)||
    !bounded(postalCode,5,6)||!bounded(email,0,254))return null;
 const tax=nip.trim().replace(/[ -]/g,'');
 const postcode=postalCode.trim().replace('-', '');
 const recipient=email.trim();
 if(!isPolishNip(tax)||!/^\d{5}$/.test(postcode)||recipient&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient))return null;
 return {name:name.trim(),nip:tax,street:street.trim(),postalCode:postcode.slice(0,2)+'-'+postcode.slice(2),city:city.trim(),email:recipient};
}

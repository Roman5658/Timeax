import config from "./hosted-operator.json";

export type HostedOperator = { name: string; address: string[]; registerLine?: string; supportEmail: string };
const printable=(s:unknown,max:number):s is string=>typeof s==="string"&&s===s.trim()&&s.length>0&&s.length<=max&&!/[\p{Cc}\p{Cf}]/u.test(s);

export function readHostedOperator(v:unknown):HostedOperator|null{
  if(!v||typeof v!=="object"||Array.isArray(v))return null;
  const x=v as Record<string,unknown>;
  if(x.confirmed!==true||!printable(x.name,180)||!Array.isArray(x.address)||x.address.length<2||x.address.length>5||!x.address.every(l=>printable(l,180))
    ||!printable(x.supportEmail,254)||!/^[-a-z0-9._+]+@(?:[-a-z0-9]+\.)+[a-z]{2,}$/i.test(x.supportEmail)
    ||x.registerLine!==undefined&&!printable(x.registerLine,180))return null;
  return {name:x.name,address:[...x.address],supportEmail:x.supportEmail,...(x.registerLine?{registerLine:x.registerLine}:{})};
}

// Fill only with the verified operator, approved public address and monitored contact.
// Existing published contact remains a fallback; no new mailbox is assumed to exist.
export const hostedOperator=readHostedOperator(config);
export const hostedSupportEmail=hostedOperator?.supportEmail??"no-reply@timeax.pl";

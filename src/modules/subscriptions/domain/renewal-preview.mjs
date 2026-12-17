const money=n=>Number.isSafeInteger(n)&&n>=100&&n<=100000000;
const term=n=>Number.isSafeInteger(n)&&n>=1;
const identity=v=>typeof v==='string'&&v.length>=1&&v.length<=120;

/** Input must come from the trusted, persisted commercial order and settlement ledger. */
export function renewalPreview({workspaceId,payerId,contract,settlements,renewsAt,now,noticeDays=7}){
 if(!identity(workspaceId)||!identity(payerId)||!contract||contract.workspaceId!==workspaceId||contract.payerId!==payerId||
   !money(contract.monthlyGross)||contract.currency!=='PLN'||typeof contract.pilotApproved!=='boolean'||!term(contract.revision)||
   !Number.isFinite(renewsAt)||!Number.isFinite(now)||!Number.isInteger(noticeDays)||noticeDays<1||noticeDays>30||!Array.isArray(settlements))throw RangeError('Invalid renewal');
 const byCycle=new Map(),byPayment=new Map();
 for(const event of settlements){
  if(event.workspaceId!==workspaceId||event.payerId!==payerId||event.state!=='settled'||
   event.kind!=='subscription-month'||event.verified!==true)continue;
  if(!term(event.sequence)||!identity(event.providerPaymentId))throw Error('Invalid verified settlement');
  const {sequence,providerPaymentId}=event;
  if(byCycle.has(sequence)&&byCycle.get(sequence)!==providerPaymentId||
     byPayment.has(providerPaymentId)&&byPayment.get(providerPaymentId)!==sequence)throw Error('Conflicting settled renewal');
  byCycle.set(sequence,providerPaymentId);byPayment.set(providerPaymentId,sequence);
 }
 const months=byCycle.size;
 if([...byCycle.keys()].some(n=>n>months))throw Error('Missing settled month');
 const cycle=months+1;
 const discount=contract.pilotApproved&&cycle<=3;
 const monthlyGross=discount?Math.round(contract.monthlyGross/2):contract.monthlyGross;
 const notice=contract.pilotApproved&&cycle===4&&renewsAt>now&&renewsAt-now<=noticeDays*86400000
  ?{key:workspaceId+':'+payerId+':'+contract.revision+':4',effectiveAt:renewsAt,currency:'PLN',monthlyGross}:null;
 return {cycle,discount,monthlyGross,regularGross:contract.monthlyGross,renewsAt,currency:'PLN',notice};
}
/** A provider charge must use this server-owned amount, not the browser form. */
export function acceptedQuoteTerms(quote,workspaceId,revision){
 if(!quote||quote.organizationId!==workspaceId||quote.revision!==revision||quote.stage!=='accepted'||
  !Number.isSafeInteger(quote.seats)||quote.seats<1001||quote.seats>1000000||!money(quote.gross))throw Error('No matching accepted quote');
 return {workspaceId,revision,seats:quote.seats,currency:'PLN',monthlyGross:quote.gross};
}

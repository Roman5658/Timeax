// Duplicate of an assistant support request to the developer mailbox.
//
// The public Timeax documents no longer publish no-reply@timeax.pl as
// the support contact (operator details are still to be completed), but
// it remains the internal default recipient until TIMEAX_SUPPORT_EMAIL
// names the monitored mailbox. TIMEAX_SUPPORT_EMAIL overrides it with
// the monitored mailbox Roman actually reads. Sending reuses the
// existing Resend mechanism of the worker-invitation mail: the same
// API key and verified timeax.pl sender work, with support-specific
// variables taking precedence. Nothing is claimed as sent unless the
// provider accepts the request.
export const DOCUMENTED_SUPPORT_EMAIL='no-reply@timeax.pl';
const providerURL='https://api.resend.com/emails';
const senderPattern=/^[a-z0-9][a-z0-9._-]{0,63}@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*timeax\.pl$/i;
const emailPattern=/^[a-z0-9.!#$%&'*+/=?^_\x60{|}~-]{1,64}@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;
const uuidPattern=/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const clean=(value,max)=>typeof value==='string'
 ?value.replace(/[\p{Cc}\p{Cf}]/gu,' ').replace(/\s+/g,' ').trim().slice(0,max):'';

export function createSupportMailer({env=process.env,fetchImpl=globalThis.fetch}={}){
 const configuredRecipient=typeof env.TIMEAX_SUPPORT_EMAIL==='string'
  ?env.TIMEAX_SUPPORT_EMAIL.trim():'';
 const recipient=configuredRecipient||DOCUMENTED_SUPPORT_EMAIL;
 const key=env.TIMEAX_SUPPORT_RESEND_API_KEY||env.TIMEAX_WORKER_INVITE_RESEND_API_KEY;
 const from=env.TIMEAX_SUPPORT_MAIL_FROM||env.TIMEAX_WORKER_INVITE_MAIL_FROM;
 const enabled=env.TIMEAX_SUPPORT_MAIL_ENABLED==='1'
  ||env.TIMEAX_WORKER_INVITE_MAIL_ENABLED==='1';
 const configured=enabled&&typeof fetchImpl==='function'
  &&recipient.length<=254&&emailPattern.test(recipient)
  &&typeof key==='string'&&/^re_[A-Za-z0-9_-]{12,190}$/.test(key)
  &&typeof from==='string'&&from.length<=254&&senderPattern.test(from);
 return Object.freeze({
  recipient,configured,
  async send(input){
   if(!configured)return {status:'not-configured',recipient};
   const text=typeof input?.text==='string'?input.text.trim().slice(0,1000):'';
   const deliveryId=typeof input?.deliveryId==='string'&&uuidPattern.test(input.deliveryId)
    ?input.deliveryId.toLowerCase():null;
   if(!text||!deliveryId)return {status:'failed',recipient};
   const lines=[
    'Новое обращение в техподдержку Timeax из помощника.',
    '',
    'Текст обращения:',
    text,
    '',
    'Причина: '+(clean(input.reason,40)||'report'),
    'Роль: '+(clean(input.role,40)||'не указана'),
    'Кабинет: '+(clean(input.kind,40)||'не указан'),
    'Раздел: '+(clean(input.section,40)||'не указан'),
    'Язык: '+(clean(input.language,10)||'не указан'),
    'Время: '+(clean(input.at,40)||'не указано'),
    'Номер обращения в админке: '+deliveryId,
    '',
    'Обращение также сохранено в админке Timeax, раздел «Обращения в техподдержку».',
   ];
   try{
    const response=await fetchImpl(providerURL,{
     method:'POST',
     headers:{authorization:'Bearer '+key,'content-type':'application/json',accept:'application/json',
      'idempotency-key':'timeax/support-request/'+deliveryId},
     body:JSON.stringify({from:'Timeax <'+from+'>',to:[recipient],
      subject:'Timeax: обращение в техподдержку',text:lines.join('\n')}),
     redirect:'error',credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(4500),
    });
    void response.body?.cancel().catch(()=>{});
    return {status:response.ok?'submitted':'failed',recipient};
   }catch{
    return {status:'failed',recipient};
   }
  },
 });
}

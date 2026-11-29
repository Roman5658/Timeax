const providerURL = 'https://api.resend.com/emails';
const loginURL = 'https://timeax.pl/login?method=code';
const senderPattern = /^[a-z0-9][a-z0-9._-]{0,63}@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*timeax\.pl$/i;
const emailPattern = /^[a-z0-9.!#$%&'*+/=?^_\x60{|}~-]{1,64}@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;
const nameValid = (value, max) => typeof value==='string' && value===value.trim() && [...value].length>=1 && [...value].length<=max && !/[\p{Cc}\p{Cf}@]/u.test(value);
const uuidPattern = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const messages = Object.freeze({
 pl: ["Twoje konto pracownika w Timeax jest gotowe", "Agencja przygotowała dla Ciebie konto pracownika w Timeax.", "Imię i nazwisko", "E-mail do logowania", "Otwórz link, wpisz ten adres e-mail i poproś o kod. Po zalogowaniu ustaw hasło w panelu. Przy kolejnych logowaniach możesz używać e-maila i hasła.", "Jeśli nie spodziewasz się tej wiadomości, możesz ją zignorować."],
 uk: ["Ваш обліковий запис працівника в Timeax готовий", "Агенція підготувала для вас обліковий запис працівника в Timeax.", "Ім’я та прізвище", "Електронна пошта для входу", "Відкрийте посилання, введіть цю адресу та запитайте код. Після входу встановіть пароль у кабінеті. Надалі ви зможете входити за поштою та паролем.", "Якщо ви не очікували цього листа, можете його проігнорувати."],
 ru: ["Ваш аккаунт работника в Timeax готов", "Агентство подготовило для вас аккаунт работника в Timeax.", "Имя и фамилия", "Почта для входа", "Откройте ссылку, введите этот адрес и запросите код. После входа задайте пароль в кабинете. В следующий раз можно войти по почте и паролю.", "Если вы не ожидали это письмо, можете его проигнорировать."],
 en: ["Your Timeax worker account is ready", "Your agency prepared a worker account for you in Timeax.", "First and last name", "Sign-in email", "Open the link, enter this email address, and request a code. After signing in, set a password in your workspace. Next time, you can sign in with your email and password.", "If you weren’t expecting this email, you can ignore it."],
});
const submitted = Object.freeze({status:'submitted'});
const retry = Object.freeze({status:'retry'});
const rejected = Object.freeze({status:'rejected'});

// The database/caller must supply an authorized recipient from the saved card,
// not a browser-provided address, and durably prevent duplicate submission.
// Resend idempotency is only 24 hours. Enable only with a verified sender and
// both link and open tracking disabled in the domain configuration.
export function createWorkerInvitationMailer({env = process.env, fetchImpl = globalThis.fetch} = {}) {
 const key = env.TIMEAX_WORKER_INVITE_RESEND_API_KEY;
 const from = env.TIMEAX_WORKER_INVITE_MAIL_FROM;
 if (env.TIMEAX_WORKER_INVITE_MAIL_ENABLED !== '1' ||
     typeof key !== 'string' || !/^re_[A-Za-z0-9_-]{12,190}$/.test(key) ||
     typeof from !== 'string' || from.length > 254 || !senderPattern.test(from) ||
     typeof fetchImpl !== 'function') return null;

 return Object.freeze({
  async send(input) {
   if (!input || typeof input !== 'object') return rejected;
   const {email,deliveryId,language,firstName,lastName} = input;
   if (typeof email !== 'string' || email.length > 254 || !emailPattern.test(email) ||
       typeof deliveryId !== 'string' || !uuidPattern.test(deliveryId) || !nameValid(firstName,59) || !nameValid(lastName,60)) return rejected;
   const [subject,intro,nameLabel,emailLabel,instructions,unexpected] = typeof language==='string' && Object.hasOwn(messages,language) ? messages[language] : messages.pl;
   try {
    const response = await fetchImpl(providerURL, {
     method:'POST',
     headers:{authorization:'Bearer '+key,'content-type':'application/json',accept:'application/json',
      'idempotency-key':'timeax/worker-invitation/'+deliveryId.toLowerCase()},
     body:JSON.stringify({from:'Timeax <'+from+'>',to:[email],subject,text:[intro,nameLabel+': '+firstName+' '+lastName+'\n'+emailLabel+': '+email,instructions,loginURL,unexpected].join('\n\n')}),
     redirect:'error',credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(4500),
    });
    // Don't read or surface provider IDs, payloads or addresses. Success means
    // provider acceptance of the send request, not delivery into the mailbox.
    void response.body?.cancel().catch(()=>{});
    if (response.ok) return submitted;
    if (response.status===408 || response.status===409 || response.status===429 || response.status>=500) return retry;
    return rejected;
   } catch {
    return retry;
   }
  },
 });
}

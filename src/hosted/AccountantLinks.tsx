import {useEffect,useRef,useState} from 'react';
import {useTranslation} from 'react-i18next';
import {Link} from 'react-router-dom';
import {RegistrationFrame} from '../components/PublicExperience';
import {PayslipsPanel} from './PayslipsPage';
import {AuthAssistant} from './AuthAssistant';
import {SupportLink} from './RegistrationHelp';
import {accountantRequest as request,AccountantAccessDenied,AccountantLinkExpired,agencyRoot,accountRoot,id,useAccountants,type Card} from './accountant-access-client';
type Profile={id:string;organizationId:string;memberId:string;name:string;companyName:string};
type Message={id:string;at:string;text:string;fromCompany:boolean};
const labels={
 ru:['Бухгалтеры','Имя бухгалтера','Создать кабинет','Скопировать ссылку','Отозвать доступ','Доступ отозван','Написать бухгалтеру','Написать компании','Отправить','Обновить','Ссылка скопирована','Доступ недоступен. Проверьте ссылку или попросите компанию выдать новую.','Проверяем доступ…','Переписка','Это приватная ссылка: любой, у кого она есть, может открыть доступные бухгалтеру расчётные листы без пароля. Передайте её лично бухгалтеру и попросите не пересылать. Ссылка действует 30 дней, затем скопируйте новую. Если она потерялась или попала к другому человеку, отзовите доступ.','Отозвать ссылку и закрыть все открытые сеансы?','Сообщение','Доступ активен','Срок ссылки истёк. Попросите компанию скопировать новую ссылку.'],
 pl:['Księgowi','Imię i nazwisko księgowego','Utwórz konto','Kopiuj link','Cofnij dostęp','Dostęp cofnięty','Napisz do księgowego','Napisz do firmy','Wyślij','Odśwież','Skopiowano link','Brak dostępu. Sprawdź link lub poproś firmę o nowy.','Sprawdzamy dostęp…','Rozmowa','To prywatny link: każda osoba, która go ma, może bez hasła otworzyć paski wynagrodzeń udostępnione księgowości. Przekaż go bezpośrednio księgowemu i poproś, aby nie przekazywał go dalej. Link działa 30 dni, potem skopiuj nowy. Cofnij dostęp, jeśli link zaginie lub trafi do innej osoby.','Cofnąć dostęp i zakończyć wszystkie otwarte sesje?','Wiadomość','Dostęp aktywny','Link wygasł. Poproś firmę o skopiowanie nowego linku.'],
 uk:['Бухгалтери','Ім’я бухгалтера','Створити кабінет','Скопіювати посилання','Відкликати доступ','Доступ відкликано','Написати бухгалтеру','Написати компанії','Надіслати','Оновити','Посилання скопійовано','Немає доступу. Перевірте посилання або попросіть компанію видати нове.','Перевіряємо доступ…','Розмова','Це приватне посилання: будь-хто, у кого воно є, може без пароля відкрити розрахункові листи, доступні бухгалтеру. Передайте його особисто бухгалтеру й попросіть не пересилати. Посилання діє 30 днів, потім скопіюйте нове. Якщо воно загубилося або потрапило до іншої людини, відкличте доступ.','Відкликати посилання та закрити всі відкриті сеанси?','Повідомлення','Доступ активний','Термін посилання сплив. Попросіть компанію скопіювати нове посилання.'],
 en:['Accountants','Accountant name','Create cabinet','Copy link','Revoke access','Access revoked','Message accountant','Message company','Send','Refresh','Link copied','Access unavailable. Check your link or ask the company for a new one.','Checking access…','Conversation','This is a private link: anyone who has it can open the payslips available to the accountant without a password. Share it directly with the accountant and ask them not to forward it. The link works for 30 days; copy a new one after that. Revoke access if the link is lost or reaches anyone else.','Revoke the link and close every active session?','Message','Access active','This link has expired. Ask the company to copy a new link.'],
};
function useLabels(){const {i18n}=useTranslation();return labels[i18n.resolvedLanguage?.split('-')[0] as keyof typeof labels]??labels.en}
export function AccountantShortcut({org,enabled}:{org:string;enabled:boolean}){
 const w=useLabels(), data=useAccountants(org,enabled);
 return data.rows?.some(r=>!r.revoked)?<Link className="button button--outline button--small" to={'/workspace/'+org+'/accountants?chat=1'}>{w[6]}</Link>:null;
}
function Chat({base,card,company}:{base:string;card:string;company:boolean}){
 const w=useLabels(),[messages,M]=useState<Message[]>(),[value,V]=useState(''),[busy,B]=useState(false),[failure,F]=useState(false),[revision,R]=useState(0);
 const op=useRef<string|null>(null);
 useEffect(()=>{
  const abort=new AbortController();let pending=false;
  async function load(){
   if(abort.signal.aborted||pending||document.hidden)return;
   pending=true;
   try{const p=await request<{id:string;messages:Message[]}>(base,'thread'+(company?'':'/'+card),company?{id:card}:undefined,AbortSignal.any([abort.signal,AbortSignal.timeout(12000)]));
    if(p.id!==card||!Array.isArray(p.messages)||p.messages.some(x=>!id(x.id)||typeof x.at!=='string'||typeof x.text!=='string'||typeof x.fromCompany!=='boolean'))throw Error();
    if(!abort.signal.aborted){M(p.messages);F(false)}
   }catch{if(!abort.signal.aborted){M(undefined);F(true)}}finally{pending=false}
  }
  void load();const timer=window.setInterval(load,30000);
  document.addEventListener('visibilitychange',load);
  return()=>{abort.abort();window.clearInterval(timer);document.removeEventListener('visibilitychange',load)};
 },[base,card,company,revision]);
 async function send(){
  if(!value.trim()||busy)return;
  B(true);F(false);op.current??=crypto.randomUUID();
  try{const r=await request<{id:string;sent:true}>(base,'send'+(company?'':'/'+card),{...(company?{id:card}:{}),operationId:op.current,text:value});
   if(!r.sent||r.id!==op.current)throw Error();V('');op.current=null;R(n=>n+1);
  }catch{F(true)}finally{B(false)}
 }
 return <section className="dashboard-panel"><h3>{w[13]}</h3>
  {failure&&<p role="alert">{w[11]}</p>}
  {messages?.map(m=><article className="notice-box" key={m.id}><strong>{m.fromCompany?w[7]:w[0]}</strong> <time dateTime={m.at}>{new Date(m.at).toLocaleString()}</time><p style={{whiteSpace:'pre-wrap'}}>{m.text}</p></article>)}
  <form className="auth-form" onSubmit={e=>{e.preventDefault();void send()}}>
   <label>{w[16]}<textarea value={value} required maxLength={2000} disabled={busy||!messages} onChange={e=>{op.current=null;V(e.target.value)}}/></label>
   <div className="form-actions"><button className="button button--primary" disabled={busy||!messages||!value.trim()}>{w[8]}</button><button type="button" className="button button--outline" onClick={()=>R(n=>n+1)}>{w[9]}</button></div>
  </form>
 </section>;
}
export function AccountantLinksManager({org}:{org:string}){
 const w=useLabels(),[name,N]=useState(''),[busy,B]=useState(false),[failure,F]=useState(false),[copied,C]=useState(false),[copyValue,U]=useState(''),[selected,S]=useState('');
 const data=useAccountants(org),op=useRef<string|null>(null);
 const chat=new URLSearchParams(location.search).get('chat')==='1';
 const active=data.rows?.filter(r=>!r.revoked)??[];
 const selectedCard=active.find(r=>r.id===selected)||(chat&&!selected&&active.length===1?active[0]:undefined);
 async function doAction(action:'create'|'copy'|'revoke',card?:Card){
  if(busy||action!=='create'&&!card||action==='revoke'&&!window.confirm(w[15]))return;
  B(true);F(false);C(false);U('');
  try{
   if(action==='create'){op.current??=crypto.randomUUID();await request(agencyRoot(org),action,{id:op.current,name:name.trim()});N('');op.current=null;data.refresh()}
   else if(action==='revoke'){await request(agencyRoot(org),action,{id:card!.id});S('');data.refresh()}
   else{const result=await request<{id:string;link:string}>(agencyRoot(org),action,{id:card!.id});
    if(result.id!==card!.id||!/^[-a-f0-9]{36}\.\d{10}\.[a-f0-9]{64}$/.test(result.link))throw Error();
    const u=location.origin+'/accountant/access#key='+result.link;
    try{await navigator.clipboard.writeText(u);C(true)}catch{U(u)}
   }
  }catch{F(true)}finally{B(false)}
 }
 return <section className="dashboard-panel"><h2>{w[0]}</h2><p className="notice-box">{w[14]}</p>
  {(failure||data.failed)&&<p role="alert">{w[11]}</p>}
  {copied&&<p role="status">{w[10]}</p>}
  {copyValue&&<label>{w[3]}<input readOnly value={copyValue} onFocus={e=>e.target.select()}/></label>}
  <form className="auth-form" onSubmit={e=>{e.preventDefault();void doAction('create')}}>
   <label>{w[1]}<input required minLength={2} maxLength={100} value={name} onChange={e=>{N(e.target.value);op.current=null}}/></label>
   <button className="button button--primary" disabled={busy||!data.rows||name.trim().length<2}>{w[2]}</button>
  </form>
  {data.rows?.map(card=><article className="notice-box" key={card.id}><strong>{card.name}</strong><p>{card.revoked?w[5]:w[17]}</p>{!card.revoked&&<div className="form-actions">
   <button type="button" className="button button--outline" disabled={busy} onClick={()=>void doAction('copy',card)}>{w[3]}</button>
   <button type="button" className="button button--outline" disabled={busy} onClick={()=>S(card.id)}>{w[6]}</button>
   <button type="button" className="button button--outline" disabled={busy} onClick={()=>void doAction('revoke',card)}>{w[4]}</button>
  </div>}</article>)}
  {selectedCard&&<Chat key={selectedCard.id} base={agencyRoot(org)} company card={selectedCard.id}/>}
 </section>;
}
export function AccountantLinkPage(){
 const w=useLabels(),[profile,P]=useState<Profile>(),[error,E]=useState(false),[expired,X]=useState(false),[chat,C]=useState(false);
 const token=useRef(new URLSearchParams(location.hash.slice(1)).get('key'));
 useEffect(()=>{
  const abort=new AbortController();
  if(location.hash)history.replaceState(history.state,'',location.pathname);
  const proof=token.current;
  void request<Profile>(accountRoot,proof?'exchange':'session',proof?{token:proof}:undefined,AbortSignal.any([abort.signal,AbortSignal.timeout(12000)]))
   .then(p=>{if(!id(p.id)||!id(p.organizationId)||!id(p.memberId)||typeof p.name!=='string'||typeof p.companyName!=='string')throw Error();
    if(!abort.signal.aborted){token.current=null;P(p)}}).catch(e=>{if(!abort.signal.aborted){if(e instanceof AccountantLinkExpired)X(true);E(true)}});
  return()=>abort.abort();
 },[]);
 useEffect(()=>{
  if(!profile)return;
  const abort=new AbortController();let pending=false;
  async function check(){
   if(abort.signal.aborted||pending||document.hidden)return;
   pending=true;
   try{const p=await request<Profile>(accountRoot,'session',undefined,AbortSignal.any([abort.signal,AbortSignal.timeout(10000)]));
    if(p.id!==profile?.id||p.organizationId!==profile.organizationId||p.memberId!==profile.memberId)throw new AccountantAccessDenied();
   }catch(e){if(!abort.signal.aborted&&e instanceof AccountantAccessDenied){P(undefined);E(true)}}finally{pending=false}
  }
  const timer=window.setInterval(check,30000);
  document.addEventListener('visibilitychange',check);
  return()=>{abort.abort();window.clearInterval(timer);document.removeEventListener('visibilitychange',check)};
 },[profile]);
 return <RegistrationFrame title={profile?.name??w[0]} lead={profile?.companyName??''}>
  {error?<><p role="alert">{expired?w[18]:w[11]}</p><SupportLink/></>:profile?<><div className="form-actions"><button type="button" className="button button--outline" onClick={()=>C(c=>!c)}>{chat?w[13]:w[7]}</button></div>
   {chat&&<Chat key={profile.id} base={accountRoot} company={false} card={profile.id}/>}
   <PayslipsPanel organizationId={profile.organizationId} accountantLink={profile.id} expectedMember={profile.memberId}/></>:<p role="status">{w[12]}</p>}
  <AuthAssistant/>
 </RegistrationFrame>;
}

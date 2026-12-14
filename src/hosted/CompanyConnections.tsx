import {useEffect,useRef,useState} from 'react';
import {useTranslation} from 'react-i18next';
import {factoryCall} from './factory-enrollment';
import {useBellAnchor} from './notification-navigation';
import {announceCompanyConnectionChange,companyConnectionAnchor} from './company-connection-notices';

const copy={
 ru:{title:'Связь с другой организацией',nip:'NIP организации',find:'Найти по NIP',empty:'По этому NIP ничего не найдено. Если ищешь завод, проверь, что он указал адрес и включил показ в поиске.',declared:'Данные указаны самой организацией',send:'Отправить заявку',choose:'Выбери площадку',incoming:'Входящие заявки',outgoing:'Отправленные заявки',accept:'Принять заявку',reject:'Отклонить',withdraw:'Отозвать',error:'Не удалось выполнить действие. Проверь выбранный кабинет и площадку или попробуй позже.',sent:'Заявка отправлена. Вторая сторона увидит её в своём кабинете.',accepted:'Связь установлена.',checked:'Я сверил данные организации.',consent:'Подтверждаю связь с этой организацией.',load:'Проверяем заявки…',refresh:'Обновить заявки'},
 pl:{title:'Połączenie z inną organizacją',nip:'NIP organizacji',find:'Szukaj po NIP',empty:'Brak wyników. Jeśli szukasz zakładu, sprawdź, czy podał adres i włączył widoczność w wyszukiwarce.',declared:'Dane podane przez organizację',send:'Wyślij wniosek',choose:'Wybierz zakład pracy',incoming:'Wnioski przychodzące',outgoing:'Wysłane wnioski',accept:'Zaakceptuj wniosek',reject:'Odrzuć',withdraw:'Wycofaj',error:'Nie udało się wykonać działania. Sprawdź konto i zakład pracy lub spróbuj później.',sent:'Wniosek wysłany. Druga strona zobaczy go na swoim koncie.',accepted:'Połączenie aktywne.',checked:'Sprawdziłem dane organizacji.',consent:'Potwierdzam połączenie z tą organizacją.',load:'Sprawdzamy wnioski…',refresh:'Odśwież wnioski'},
 uk:{title:'Зв’язок з іншою організацією',nip:'NIP організації',find:'Знайти за NIP',empty:'Нічого не знайдено. Якщо шукаєш завод, перевір, що він додав адресу та увімкнув показ у пошуку.',declared:'Дані вказані організацією',send:'Надіслати заявку',choose:'Обери майданчик',incoming:'Вхідні заявки',outgoing:'Надіслані заявки',accept:'Прийняти заявку',reject:'Відхилити',withdraw:'Відкликати',error:'Не вдалося виконати дію. Перевір кабінет і майданчик або спробуй пізніше.',sent:'Заявку надіслано. Інша сторона побачить її у своєму кабінеті.',accepted:'Зв’язок встановлено.',checked:'Я звірив дані організації.',consent:'Підтверджую зв’язок з цією організацією.',load:'Перевіряємо заявки…',refresh:'Оновити заявки'},
 en:{title:'Connect to another organisation',nip:'Organisation NIP',find:'Find by NIP',empty:'No results. If you are looking for a factory, check that it entered its address and enabled search visibility.',declared:'Details supplied by the organisation',send:'Send request',choose:'Choose worksite',incoming:'Incoming requests',outgoing:'Sent requests',accept:'Accept request',reject:'Decline',withdraw:'Withdraw',error:'The action could not be completed. Check the account and worksite, or try again later.',sent:'Request sent. The other party can see it in their workspace.',accepted:'Connection active.',checked:'I checked the organisation details.',consent:'I confirm the connection with this organisation.',load:'Checking requests…',refresh:'Refresh requests'},
};
const reconnectCopy={
 ru:{open:'На площадке осталась открытая NFC-смена этого агентства. Связь пока не восстановлена.',fresh:'Эта заявка была отправлена до отключения. Отправьте новую заявку по NIP.'},
 pl:{open:'W tej lokalizacji pozostała otwarta zmiana NFC tej agencji. Połączenie nie zostało przywrócone.',fresh:'Ten wniosek wysłano przed rozłączeniem. Wyślij nowy wniosek po NIP.'},
 uk:{open:'На майданчику ще відкрита NFC-зміна цієї агенції. Звʼязок поки не відновлено.',fresh:'Цю заявку надіслано до відключення. Надішліть нову заявку за NIP.'},
 en:{open:'This agency still has an open NFC shift at the worksite. The connection was not restored.',fresh:'This request was sent before disconnection. Send a new request using the NIP.'},
};
type Site={id:string;name:string};
type Match={id:string;name:string;address:string|null;declared:boolean;worksiteId?:string|null};
type Offer={id:string;name:string;incoming:boolean;siteName:string|null;selectedWorksiteId?:string|null;selectedAddress?:string|null};
const normalized=(s:string)=>s.replace(/[\s-]/g,'');
const valid=(s:string)=>/^\d{10}$/.test(s)&&[6,5,7,2,3,4,5,6,7].reduce((n,w,i)=>n+w*Number(s[i]),0)%11===Number(s[9]);
const isMatch=(x:Match)=>typeof x?.id==='string'&&typeof x.name==='string'&&(x.address===null||typeof x.address==='string')&&typeof x.declared==='boolean';
const isOffer=(x:Offer)=>typeof x?.id==='string'&&typeof x.name==='string'&&typeof x.incoming==='boolean'&&(x.siteName===null||typeof x.siteName==='string');

export function CompanyConnections({organizationId,kind,sites=[],onChanged,mode='both',revision=0}:{organizationId:string;kind:'agency'|'factory';sites?:Site[];onChanged:()=>void;mode?:'search'|'inbox'|'both';revision?:number}){
 useBellAnchor(mode!=='search');
 const {i18n}=useTranslation();const c=copy[i18n.resolvedLanguage?.split('-')[0] as keyof typeof copy]??copy.en;
 const [nip,setNip]=useState(''),[found,setFound]=useState<Match[]>(),[selected,setSelected]=useState<Match>(),[site,setSite]=useState(''),[decisionSite,setDecisionSite]=useState('');
 const [offers,setOffers]=useState<Offer[]|null>(null),[busy,setBusy]=useState(false),[failed,setFailed]=useState(false),[notice,setNotice]=useState<'sent'|'accepted'>(),[checked,setChecked]=useState(false),[review,setReview]=useState<string>(),[refresh,refreshOffers]=useState(0);
 const pending=useRef(false),[reconnectError,setReconnectError]=useState<'open'|'fresh'>();
 const reconnect=reconnectCopy[i18n.resolvedLanguage?.split('-')[0] as keyof typeof reconnectCopy]??reconnectCopy.en;
 useEffect(()=>{
  if(mode==='search')return;
  const controller=new AbortController();
  void factoryCall('company-connection-list',{organizationId},controller.signal).then(result=>{
   const rows=(result as {offers?:Offer[]}).offers;if(!Array.isArray(rows)||!rows.every(isOffer))throw Error();
   if(!controller.signal.aborted)setOffers(rows);
  }).catch(()=>{if(!controller.signal.aborted){setOffers([]);setFailed(true)}});
  return()=>controller.abort();
 },[organizationId,refresh,mode,revision]);
 async function run(fn:()=>Promise<void>){
  if(pending.current)return;pending.current=true;setBusy(true);setFailed(false);setNotice(undefined);setReconnectError(undefined);
  try{await fn()}catch(e){if(e instanceof Error&&e.message==='open-nfc-shift')setReconnectError('open');else if(e instanceof Error&&e.message==='new-reconnect-offer-required')setReconnectError('fresh');else setFailed(true)}finally{pending.current=false;setBusy(false)}
 }
 async function lookup(){
  const raw=await factoryCall('company-connection-search',{organizationId,nip:normalized(nip)}) as {matches?:Match[]};
  if(!Array.isArray(raw.matches)||!raw.matches.every(isMatch))throw Error();
  setFound(raw.matches);
 }
 async function send(){
  if(!selected||!checked)return;
  const r=await factoryCall('company-connection-send',{organizationId,nip:normalized(nip),targetId:selected.id,worksiteId:kind==='factory'?site:selected.worksiteId??null,confirmed:true}) as {state:string};
  if(r.state!=='pending')throw Error();setNotice('sent');setSelected(undefined);setFound(undefined);setChecked(false);refreshOffers(n=>n+1);onChanged();announceCompanyConnectionChange(organizationId);
 }
 async function decide(id:string,decision:'accept'|'reject'|'withdraw'){
  const r=await factoryCall('company-connection-decide',{organizationId,id,decision,worksiteId:kind==='factory'&&decision==='accept'?(offers?.find(o=>o.id===id)?.selectedWorksiteId??decisionSite):null,confirmed:decision==='accept'}) as {state:string};
  if(decision==='accept'&&r.state!=='accepted')throw Error();
  setReview(undefined);setDecisionSite('');refreshOffers(n=>n+1);onChanged();announceCompanyConnectionChange(organizationId);if(decision==='accept')setNotice('accepted');
 }
 const pick=(value:string,set:(v:string)=>void)=><label className="field-label">{c.choose}<select required value={value} onChange={e=>set(e.target.value)} disabled={busy}><option value="">{c.choose}</option>{sites.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>;
 const list=(incoming:boolean)=>(offers??[]).filter(o=>o.incoming===incoming);
 if(mode==='inbox'&&(!offers?.length)&&!failed)return null;
 return <section className={mode==='search'?'company-connection-search':'notice-box'}>
  {mode!=='search'&&<><h3>{c.title}</h3><button type="button" className="button button--outline" disabled={busy} onClick={()=>{setFailed(false);refreshOffers(n=>n+1)}}>{c.refresh}</button></>}
  {mode!=='inbox'&&<><form className="auth-form" onSubmit={e=>{e.preventDefault();if(valid(normalized(nip)))void run(lookup)}}>
   <label className="field-label">{c.nip}<input inputMode="numeric" autoComplete="off" maxLength={20} value={nip} disabled={busy} onChange={e=>{setNip(e.target.value);setFound(undefined);setSelected(undefined);setChecked(false)}} /></label>
   <button type="submit" className="button button--primary" disabled={busy||!valid(normalized(nip))}>{c.find}</button>
  </form>
  {found?.length===0&&<p role="status">{c.empty}</p>}
  {found&&found.length>0&&<ul className="hosted-site-list">{found.map(m=><li key={m.id}><button type="button" className="button button--outline" aria-pressed={selected?.id===m.id} disabled={busy} onClick={()=>{setSelected(m);setChecked(false)}}>{m.name}{m.address?' · '+m.address:''}</button>{m.declared&&<p>{c.declared}</p>}</li>)}</ul>}
  {selected&&<div className="auth-form">
   {kind==='factory'&&pick(site,setSite)}
   <label><input type="checkbox" checked={checked} onChange={e=>setChecked(e.target.checked)} disabled={busy}/>{c.checked}</label>
   <button type="button" className="button button--primary" disabled={busy||!checked||kind==='factory'&&!site} onClick={()=>void run(send)}>{c.send}</button>
  </div>}</>}
  {mode==='both'&&offers===null&&!failed&&<p role="status">{c.load}</p>}
  {[true,false].map(incoming=>list(incoming).length>0&&<div key={String(incoming)}><h4>{incoming?c.incoming:c.outgoing}</h4>
   <ul className="hosted-site-list">{list(incoming).map(o=><li key={o.id} id={incoming?companyConnectionAnchor(o.id):undefined} tabIndex={incoming?-1:undefined} className="notice-box"><strong>{o.name}</strong>{(o.selectedAddress??o.siteName)&&<p>{o.selectedAddress??o.siteName}</p>}
    {incoming?<><button type="button" className="button button--outline" disabled={busy} onClick={()=>{setReview(o.id);setDecisionSite('')}}>{c.accept}</button><button type="button" className="button button--outline" disabled={busy} onClick={()=>void run(()=>decide(o.id,'reject'))}>{c.reject}</button>
     {review===o.id&&<div>{kind==='factory'&&!o.selectedWorksiteId&&pick(decisionSite,setDecisionSite)}<button type="button" className="button button--primary" disabled={busy||kind==='factory'&&!o.selectedWorksiteId&&!decisionSite} onClick={()=>void run(()=>decide(o.id,'accept'))}>{c.consent}</button></div>}</>:<button type="button" className="button button--outline" disabled={busy} onClick={()=>void run(()=>decide(o.id,'withdraw'))}>{c.withdraw}</button>}
   </li>)}</ul></div>)}
  {reconnectError&&<p role="alert">{reconnect[reconnectError]}</p>}{failed&&<p role="alert">{c.error}</p>}{notice&&<p role="status">{c[notice]}</p>}
 </section>;
}

import {useEffect,useRef,useState} from 'react';
import {useTranslation} from 'react-i18next';
import {checkoutCopy} from './subscription-checkout-copy';

const copy={
 pl:{title:'Dane zakładu',name:'Nazwa',nip:'NIP podany w Timeax',address:'Adres zakładu',show:'Pokaż zakład agencjom wyszukującym dokładny NIP',hint:'Po włączeniu agencja znajdzie nazwę i adres zakładu po dokładnym NIP. Podanie NIP nie potwierdza tożsamości firmy ani nie udostępnia danych pracowników.',needed:'Aby włączyć wyszukiwanie, wpisz adres zakładu. Użyj adresu firmowego, nie prywatnego.',missingNip:'W tym koncie nie ma numeru NIP.',loading:'Wczytuję dane zakładu…',save:'Zapisz dane zakładu',saving:'Zapisuję…',saved:'Zapisano dane zakładu.',error:'Nie udało się wczytać lub zapisać danych zakładu.',retry:'Spróbuj ponownie'},
 ru:{title:'Данные завода',name:'Название',nip:'NIP, указанный в Timeax',address:'Адрес завода',show:'Показывать завод агентствам при поиске по точному NIP',hint:'При включении агентство сможет найти название и адрес завода по точному NIP. Ввод NIP не подтверждает компанию и не открывает данные работников.',needed:'Для поиска укажи рабочий адрес завода, а не личный адрес.',missingNip:'В этом кабинете не указан NIP.',loading:'Загружаем данные завода…',save:'Сохранить данные завода',saving:'Сохраняем…',saved:'Данные завода сохранены.',error:'Не удалось загрузить или сохранить данные завода.',retry:'Попробовать снова'},
 uk:{title:'Дані заводу',name:'Назва',nip:'NIP, указаний у Timeax',address:'Адреса заводу',show:'Показувати завод агентствам у пошуку за точним NIP',hint:'Після ввімкнення агентство зможе знайти назву й адресу заводу за точним NIP. Введення NIP не підтверджує компанію й не відкриває дані працівників.',needed:'Для пошуку вкажіть робочу адресу заводу, а не особисту.',missingNip:'У цьому кабінеті не вказано NIP.',loading:'Завантажуємо дані заводу…',save:'Зберегти дані заводу',saving:'Зберігаємо…',saved:'Дані заводу збережено.',error:'Не вдалося завантажити або зберегти дані заводу.',retry:'Спробувати ще раз'},
 en:{title:'Factory details',name:'Name',nip:'NIP entered in Timeax',address:'Factory address',show:'Show this factory to agencies searching by exact NIP',hint:'When on, agencies with the exact NIP can find the factory name and address. Entering a NIP does not verify the company or share worker data.',needed:'To enable search, enter the factory’s business address, not a private address.',missingNip:'There is no NIP on this account.',loading:'Loading factory details…',save:'Save factory details',saving:'Saving…',saved:'Factory details saved.',error:'Could not load or save factory details.',retry:'Try again'}
} as const;

type Draft={businessAddress:string;directoryVisible:boolean};
type Profile=Draft&{organizationId:string;name:string;nip:string|null};

async function factoryProfile(organizationId:string,signal:AbortSignal,draft?:Draft):Promise<Profile>{
 const response=await fetch('/api/factory-profile/'+encodeURIComponent(organizationId),{
  method:draft?'POST':'GET',credentials:'same-origin',cache:'no-store',signal,
  ...(draft?{headers:{'Content-Type':'application/json'},body:JSON.stringify(draft)}:{})
 });
 if(!response.ok)throw Error('profile unavailable');
 const v=await response.json();
 if(!v||v.organizationId!==organizationId||typeof v.name!=='string'||(v.nip!==null&&typeof v.nip!=='string')
   ||typeof v.businessAddress!=='string'||typeof v.directoryVisible!=='boolean')throw Error('profile unavailable');
 return v;
}

export function FactoryBusinessProfile({organizationId}:{organizationId:string}){
 const {i18n}=useTranslation();
 const locale=(i18n.resolvedLanguage??i18n.language??'pl').split('-')[0];
 const c=Object.hasOwn(copy,locale)?copy[locale as keyof typeof copy]:copy.pl;
 const [profile,setProfile]=useState<Profile>();
 const [address,setAddress]=useState('');
 const [visible,setVisible]=useState(false);
 const [status,setStatus]=useState<'load'|'idle'|'save'|'saved'|'error'>('load');
 const [reload,setReload]=useState(0);
 const saveRequest=useRef<AbortController|null>(null);
 useEffect(()=>{
  const ac=new AbortController();
  setProfile(undefined);setAddress('');setVisible(false);setStatus('load');
  void factoryProfile(organizationId,ac.signal).then(p=>{
   if(ac.signal.aborted)return;
   setProfile(p);setAddress(p.businessAddress);setVisible(p.directoryVisible);setStatus('idle');
  }).catch(()=>{if(!ac.signal.aborted)setStatus('error')});
  return ()=>{ac.abort();saveRequest.current?.abort();saveRequest.current=null};
 },[organizationId,reload]);
 const dirty=profile&&(profile.businessAddress!==address.trim()||profile.directoryVisible!==visible);
 const canEdit=Boolean(profile)&&status!=='save';
 const canSave=canEdit&&dirty&&(!visible||(Boolean(profile?.nip)&&Boolean(address.trim())));
 async function save(){
  if(!canSave||saveRequest.current)return;
  const ac=new AbortController();saveRequest.current=ac;setStatus('save');
  try{
   const p=await factoryProfile(organizationId,ac.signal,{businessAddress:address.trim(),directoryVisible:visible});
   if(!ac.signal.aborted){setProfile(p);setAddress(p.businessAddress);setVisible(p.directoryVisible);setStatus('saved')}
  }catch{if(!ac.signal.aborted)setStatus('error')}
  finally{if(saveRequest.current===ac)saveRequest.current=null}
 }
 return <section className="notice-box" aria-labelledby="factory-business-profile-title">
  <h3 id="factory-business-profile-title">{c.title}</h3>
  {status==='load'&&<p role="status">{c.loading}</p>}
  {status==='error'&&<p role="alert">{c.error}</p>}
  {!profile&&status==='error'&&<button type="button" className="button button--outline" onClick={()=>setReload(n=>n+1)}>{c.retry}</button>}
  {profile&&<>
   <p className="muted-copy"><strong>{checkoutCopy(locale).buyer}:</strong> {checkoutCopy(locale).hint}</p>
   <dl><dt>{c.name}</dt><dd>{profile.name}</dd><dt>{c.nip}</dt><dd>{profile.nip??c.missingNip}</dd></dl>
   <form className="auth-form" onSubmit={e=>{e.preventDefault();void save()}}>
    <label className="field-label">{c.address}
     <input autoComplete="street-address" name="factory-business-address" value={address} maxLength={200} disabled={!canEdit}
      aria-describedby="factory-business-address-hint" onChange={e=>{setAddress(e.currentTarget.value);setStatus('idle')}}/>
    </label>
    <p id="factory-business-address-hint">{c.needed}</p>
    <label><input type="checkbox" checked={visible} disabled={!canEdit||(!profile.nip&&!visible)}
     aria-describedby="factory-directory-visibility-hint" onChange={e=>{setVisible(e.currentTarget.checked);setStatus('idle')}}/> {c.show}</label>
    <p id="factory-directory-visibility-hint">{c.hint}</p>
    <div><button type="submit" className="button button--primary" disabled={!canSave}>{status==='save'?c.saving:c.save}</button></div>
    {status==='saved'&&<p role="status">{c.saved}</p>}
   </form>
  </>}
 </section>;
}


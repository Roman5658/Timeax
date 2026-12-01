import {createStationaryRehearsal,sites} from './stationary.js';
const $=id=>document.getElementById(id);
const app=createStationaryRehearsal();
let timer, message='';
const agency=$('agency-site'), worker=$('worker-site'), tag=$('tap-tag'), dialog=$('modal');
const scope=()=>worker.value;
const siteLabel=id=>sites[id].agency+' · '+sites[id].production;
const pretty=new Intl.DateTimeFormat('pl-PL',{timeZone:'Europe/Warsaw',hour:'2-digit',minute:'2-digit',second:'2-digit'});
const option=(value,label)=>Object.assign(document.createElement('option'),{value,textContent:label});
for(const id of Object.keys(sites)){
 agency.append(option(id,siteLabel(id)));
 worker.append(option(id,siteLabel(id)+' · '+sites[id].worker));
}
function draw(){
 clearTimeout(timer);
 const id=scope(), assigned=app.tag(agency.value), chosen=tag.value, offer=app.current(id);
 $('agency-status').textContent=assigned?'Przypisana karta testowa: '+assigned:'Brak przypisanej karty.';
 $('bind').textContent=assigned?'Wymień kartę testową':'Przypisz kartę testową';
 $('disable').disabled=!assigned;
 tag.replaceChildren(option('','Wybierz kartę testową…'));
 for(const key of Object.keys(sites))if(app.tag(key))tag.append(option(app.tag(key),siteLabel(key)+' · '+app.tag(key)));
 if([...tag.options].some(o=>o.value===chosen))tag.value=chosen;
 $('worker-scope').textContent=siteLabel(id);
 $('tap').disabled=!!offer||!tag.value;
 $('start').disabled=offer?.action!=='start';
 $('end').disabled=offer?.action!=='end';
 $('status').textContent=offer?'Karta rozpoznana: '+siteLabel(offer.scope)+'. Potwierdź w ciągu 12 sekund.':
  message||'Wybierz i zasymuluj zbliżenie karty. Przyciski nie są aktywne.';
 const {start,completed}=app.shift(id),last=completed.at(-1);
 $('ledger').textContent=start!==null?'Próba: rozpoczęcie o '+pretty.format(start):
 last?'Zakończone zmiany próbne: '+completed.length+'. Ostatnia: '+pretty.format(last.start)+' – '+pretty.format(last.end):'Nie ma jeszcze zapisów próbnych.';
 if(offer)timer=setTimeout(()=>{message='Minął czas na potwierdzenie. Zbliż kartę ponownie.';draw()},Math.max(1,offer.expiresAt-Date.now()));
}
$('bind').onclick=()=>{app.bind(agency.value);message='';draw()};
$('disable').onclick=()=>{app.disable(agency.value);message='';draw()};
agency.onchange=draw;
worker.onchange=()=>{for(const key of Object.keys(sites))app.cancel(key);message='';draw()};
tag.onchange=draw;
$('tap').onclick=()=>{message=app.tap(scope(),tag.value)?'':'Ta karta nie pasuje do Twojego przydziału lub jest nieaktywna.';draw()};
function finish(action){
 const offer=app.current(scope());
 if(offer?.action!==action)return;
 const receipt=app.record(scope(),offer.id);
 message=receipt?'Zapis próbny: '+pretty.format(receipt.at)+'. Do drugiej czynności potrzebna jest nowa próba zbliżenia karty.':'Nie zapisano. Zbliż kartę ponownie.';
 draw();
}
$('start').onclick=()=>finish('start');$('end').onclick=()=>finish('end');
$('open').onclick=()=>{message='';draw();dialog.showModal()};
$('close').onclick=()=>dialog.close();
dialog.addEventListener('close',()=>{app.cancel(scope());draw()});
function hide(){app.cancel(scope());message='';draw()}
document.addEventListener('visibilitychange',()=>{if(document.hidden)hide()});
window.addEventListener('pagehide',hide);
draw();

const $=id=>document.getElementById(id);
const query=new URLSearchParams(location.search);
let role=query.get('role')==='factory'?'factory':sessionStorage.getItem('pilot-role')==='factory'?'factory':'agency';
if(query.get('role')==='agency')role='agency';
let data, quote, gift, busy=false, token=query.get('token'), returned=query.get('return');
if(location.search)history.replaceState(null,'','/');
const currency=v=>new Intl.NumberFormat('pl-PL',{style:'currency',currency:'PLN'}).format(v/100);
const planLabel=id=>data.plans.find(x=>x.id===id)?.label??id;
const status=x=>$('status').textContent=x;
async function api(action,body){
 const r=await fetch('/api/'+action+(body?'':'?role='+role),body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({role,...body})}:{cache:'no-store'});
 const out=await r.json();if(!r.ok)throw Error(out.error);return out;
}
function stat(label,value){
 const box=document.createElement('div'), span=document.createElement('span'), strong=document.createElement('strong');
 span.textContent=label;span.className='stat-label';strong.textContent=value;box.append(span,strong);return box;
}
function price(){
 const plan=data.plans.find(x=>x.id===$('plans').value);
 $('price').textContent=plan?currency(plan.cents)+' за месяц'+(data.canReadLive?' · свободных мест: '+Math.max(0,plan.capacity-data.used):''):'';
}
function render(){
 const s=data, p=s.current, n=s.next, old=$('plans').value;
 const external=s.role==='factory', sandbox=s.mode==='paypal-sandbox', after=returned===s.pending?.id&&!!token;
 $('agency').setAttribute('aria-pressed',String(!external));$('factory').setAttribute('aria-pressed',String(external));
 $('agency').disabled=$('factory').disabled=busy;
 $('tenant').textContent=s.name+' · Подписка';
 $('mode').textContent='Закрытая проба · вымышленные данные · '+(sandbox?'PayPal Sandbox':'симуляция, без PayPal');
 $('period').textContent=p?(p.kind==='trial'?'Пробный период · 7 дней':p.kind==='gift'?'Подаренный доступ':'Активна в тесте')+' · '+planLabel(p.plan)+' · до '+p.end+' (не включая)':'Подписка ещё не активна';
 $('stats').hidden=!s.canReadLive;
 if(!s.canReadLive)$('stats').replaceChildren();else $('stats').replaceChildren(stat(external?'Свои работники':'Работники агентства',s.used),...(external?[stat('От агентств, вне лимита',s.external)]:[]),stat('Свободные места',s.free??'—'));
 $('access').textContent=s.access==='read-only'?'Только архив. Текущие заводы, работники и новые часы недоступны до продления подписки.':s.access==='grace'?'Льготный срок до '+s.graceUntil+' (не включая). Продли подписку, чтобы не потерять доступ к редактированию.':'';
 $('rule').textContent=external?'Работники от агентств не занимают места в подписке завода.':'Площадки не влияют на лимит. Считаются работники агентства.';
 $('next').textContent=n?'Следующий период: '+planLabel(n.plan)+' с '+n.start+'. До этой даты действует текущий тариф.':'';
 $('plans').replaceChildren(...s.plans.map(x=>new Option(x.label+' · до '+x.capacity+' работников',x.id,false,false)));
 if(s.plans.some(x=>x.id===old))$('plans').value=old;
 price();

 $('options').hidden=!!s.next||!!s.pending||!!quote;
 $('plans').disabled=$('order').disabled=busy;
 $('order').textContent=p?'Выбрать тариф на следующий месяц':'Активировать подписку';
 $('confirm').hidden=!quote;
 $('pending').hidden=!s.pending;
 $('pay').textContent=sandbox?'Перейти в PayPal Sandbox':'Подтвердить тестовый заказ';
 if(quote)$('quote').textContent=planLabel(quote.plan)+': '+currency(quote.cents)+' · '+quote.start+' — '+quote.end+' (не включая). Без автопродления.';
 $('pendingText').textContent=s.pending?planLabel(s.pending.plan)+' · '+currency(s.pending.amount):'';
 $('resume').textContent=sandbox?(after?'Подтвердить оплату в Sandbox':'Открыть PayPal Sandbox'):'Симулировать успешную оплату';
 $('cancel').disabled=busy||after;
 for(const id of ['pay','back','resume','gift','gift-quote','gift-days','jump-1','jump-3','jump-7','jump-30'])$(id).disabled=busy;
 $('admin').hidden=!s.demoAdmin;
 $('recipient').textContent='Получатель: '+s.name;
 $('fixture-days').textContent='Время репетиции: '+s.offset+' дн. вперёд.';
 $('gift-dates').textContent=gift?gift.quote.start+' — '+gift.quote.end+' (не включая) · '+planLabel(gift.quote.plan)+' · 0 PLN':'';
 $('gift').hidden=!gift;
}
async function refreshWorkspace(){
 const host=$('workspace');
 host.hidden=true;$('live').textContent='';$('reports').replaceChildren();
 $('export').href='/api/archive.csv?role='+role;
 const [archive,live]=await Promise.all([api('archive'),data.canReadLive?api('workspace'):null]);
 if(live){$('live').textContent=live.sites.join(', ')+' · Работники: '+live.workers;host.hidden=false;}
 if(!archive.reports.length){
  const item=document.createElement('li');item.textContent='Доступных табелей пока нет.';$('reports').append(item);return;
 }
 $('reports').replaceChildren(...archive.reports.map(report=>{
  const item=document.createElement('li');item.textContent=report.start+' · '+report.hours+' ч.';return item;
 }));
}
async function run(fn){
 if(busy)return;
 busy=true;status('');if(data)render();
 try{await fn();}catch(e){status(e.message==='quote-changed'?'Условия изменились. Проверь новый период.':'Действие не подтверждено. Код: '+e.message);try{data=await api('context');}catch{}}
 finally{if(data){try{await refreshWorkspace();}catch{}busy=false;render();}else busy=false;}
}
async function choose(next){
 if(role===next&&data)return;
 role=next;sessionStorage.setItem('pilot-role',role);quote=null;gift=null;
 $('plans').value='';data=await api('context');
}
$('agency').onclick=()=>run(()=>choose('agency'));
$('factory').onclick=()=>run(()=>choose('factory'));
$('plans').onchange=price;

$('gift-days').onchange=()=>{gift=null;render();};
$('gift-quote').onclick=()=>run(async()=>{gift={quote:await api('gift-quote',{duration:$('gift-days').value}),key:crypto.randomUUID()};});
$('gift').onclick=()=>run(async()=>{await api('gift',gift);gift=null;data=await api('context');status('Подаренный период добавлен. Списаний нет.');});
for(const days of [1,3,7,30])$('jump-'+days).onclick=()=>run(async()=>{
 await api('time',{days});gift=null;quote=null;data=await api('context');
});
$('order').onclick=()=>run(async()=>{quote=await api('quote',{plan:$('plans').value});});
$('back').onclick=()=>{quote=null;render();};
$('pay').onclick=()=>run(async()=>{
 const x=await api('create',{quote});quote=null;
 if(x.approve){location.assign(x.approve);return;}
 data=await api('context');status('Тестовый заказ создан. Подписка ещё не изменилась.');
});
$('resume').onclick=()=>run(async()=>{
 const p=data.pending;
 if(p.approve&&!(returned===p.id&&token)){location.assign(p.approve);return;}
 data=await api('complete',{id:p.id,token:p.approve?token:null});returned=null;token=null;
 status('Тестовая оплата подтверждена. Реальных списаний нет.');
});
$('cancel').onclick=()=>run(async()=>{
 data=await api('cancel',{id:data.pending.id});status('Заказ отменён. Тариф не изменился.');
});
run(async()=>{data=await api('context');if(query.has('cancel'))status('Оплата не завершена. Продолжи или отмени заказ.');});

import assert from 'node:assert/strict';
import {test} from 'node:test';
import {Writable} from 'node:stream';
import {createElement as h} from 'react';
import {renderToPipeableStream} from 'react-dom/server';
import {MemoryRouter} from 'react-router-dom';
import {createServer} from 'vite';
import {foremanHomeLinks} from '../src/hosted/foreman-home-navigation.ts';

const organizationId='10000000-0000-4000-8000-000000000001';
const membershipId='10000000-0000-4000-8000-000000000002';
const site='10000000-0000-4000-8000-000000000003';
const otherSite='10000000-0000-4000-8000-000000000004';
const worker='10000000-0000-4000-8000-000000000005';
const base='/workspace/'+organizationId;
const access={version:1,state:'ready',organization:{id:organizationId,kind:'factory'},membership:{id:membershipId,role:'team_leader'},worksites:[{id:site,name:'Worksite A'},{id:otherSite,name:'Worksite B'}]};

test('dashboard destinations keep only a verified worksite and never silently choose one of many',()=>{
 assert.equal(foremanHomeLinks(access,worker).attendance,base+'/factory-timecards?view=attendance#factory-attendance');
 assert.equal(foremanHomeLinks(access,otherSite).timesheets,base+'/timesheets?site='+otherSite);
 assert.equal(foremanHomeLinks({...access,worksites:[access.worksites[0]]}).attendance,base+'/factory-timecards?view=attendance&site='+site+'#factory-attendance');
});

function render(element){
 return new Promise((resolve,reject)=>{
  let html='';
  const out=new Writable({write(chunk,_encoding,done){html+=chunk.toString();done()}});
  const stream=renderToPipeableStream(element,{onAllReady(){stream.pipe(out)},onError:reject});
  out.on('finish',()=>resolve(html));
 });
}

test('hosted foreman entry restores overview and admits hours, attendance, workers and monthly timesheets',async()=>{
 const originalLocation=globalThis.location,originalDocument=globalThis.document,originalWindow=globalThis.window;
 globalThis.location=new URL('https://timeax.pl');
 globalThis.document={documentElement:{lang:'pl'}};
 globalThis.window={location:globalThis.location,matchMedia:()=>({matches:false}),fetch:()=>{throw Error('Network calls are not allowed in this render')}};
 const vite=await createServer({configFile:'vite.hosted.config.ts',server:{middlewareMode:true,ws:false},appType:'custom',optimizeDeps:{noDiscovery:true,include:[]}});
 try{
  const {HostedCabinetRoute}=await vite.ssrLoadModule('/src/hosted/HostedCabinet.tsx');
  const {foremanCalendarDays,ForemanWorkerCalendar}=await vite.ssrLoadModule('/src/hosted/ForemanWorkerCalendar.tsx');
  const {ThemeProvider}=await vite.ssrLoadModule('/src/app/ThemeContext.tsx');
  const {ForemanReviewPanel}=await vite.ssrLoadModule('/src/hosted/ForemanReviewPanel.tsx');
  const {LaunchCabinetFeatures}=await vite.ssrLoadModule('/src/hosted/launch-cabinet-features.ts');
  const {default:i18n,hostedTranslationsReady}=await vite.ssrLoadModule('/src/hosted/hosted-i18n.ts');
  await hostedTranslationsReady;
  await i18n.changeLanguage('pl');
  const route=(section,url)=>render(h(ThemeProvider,null,h(MemoryRouter,{initialEntries:[url]},h(LaunchCabinetFeatures.Provider,{value:{access,features:{public:false,productions:false,ops:[],logout:false},
   // SSR runs no effects, so the async own-scope roster read cannot
   // resolve; seed it exactly as a launch handoff would. The cabinet
   // still re-reads and overwrites this in a real browser.
   foremanScope:{org:organizationId,member:membershipId,site,isOwn:false,canSendOwn:false}}},
   h(HostedCabinetRoute,{section,organizationId,fallback:'unexpected-entry-fallback'})))));
  const home=await route('home',base);
  assert.match(home,/href="[^"]+view=attendance[^"]*"/);
  assert.match(home,/aria-haspopup="dialog"/);
  assert.match(home,/Lista obecności/);
  assert.match(home,/id="foreman-reviews"/);
  assert.match(home,/Do sprawdzenia/);
  assert.match(home,/workflow-stat-grid--four/);
  assert.ok(home.indexOf('id="leader-team"')>home.indexOf('workflow-stat-grid--four'));
  assert.match(home,/Foldery zespołu/);
  const shifts=[{sent:false,state:'ready',data:{localDate:'2026-12-10',paidMinutes:240}},
   {sent:false,state:'needs-review',data:{localDate:'2026-12-10',paidMinutes:30}},
   {sent:true,state:'ready',data:{localDate:'2026-12-11',paidMinutes:60}},
   {sent:false,state:'ready',data:{localDate:'2026-11-30',paidMinutes:500}}];
  const cells=foremanCalendarDays('2026-12',shifts);
  assert.equal(cells.length,31);
  assert.deepEqual(cells[9],{day:'2026-12-10',minutes:270,count:2,pending:true});
  assert.equal(cells[10].pending,false);
  assert.deepEqual(foremanCalendarDays('',shifts),[]);
  assert.equal(foremanCalendarDays('2028-02',[]).length,29);
  const calendar=await render(h(ForemanWorkerCalendar,{month:'2026-12',shifts,day:'2026-12-10',onDay(){},onMonth(){}}));
  assert.match(calendar,/Kalendarz pracownika/);
  assert.match(calendar,/aria-pressed="true" data-pending="true"/);
  assert.match(calendar,/>5:30</);
  const links=foremanHomeLinks(access);
  for(const [section,url] of [['workers',links.workers],['factory-timecards',links.attendance],['factory-timecards',links.timekeeping+'?site='+site+'&worker='+worker],['timesheets',links.timesheets]]){
   const html=await route(section,url);
   assert.doesNotMatch(html,/unexpected-entry-fallback/);
   assert.match(html,/portal-layout--leader/);
  }
  const direct=await route('factory-timecards',links.attendance);
  assert.match(direct,/id="factory-attendance"/);
  assert.doesNotMatch(direct,/<dialog/);
  const review=await route('factory-timecards',base+'/factory-timecards?view=review#factory-review-'+worker);
  assert.match(review,/id="foreman-reviews"/);
  assert.doesNotMatch(review,/unexpected-entry-fallback/);
  const reviewShift={id:worker,worksite_id:site,membership_id:worker,agency_id:organizationId,source:'self',state:'needs-review',revision:2,sent:false,reviewRequestOpen:true,reviewRequest:'Zapis z telefonu',data:{localDate:'2099-12-10',startTime:'06:00',endTime:'14:00',endAt:'2099-12-10T13:00:00Z'}};
  const verified={organizationId,membershipId,role:'team_leader',sites:[{id:site,factoryId:organizationId,name:'Worksite A'}],assignments:[{worksiteId:site,membershipId:worker,agencyId:organizationId,agencyName:'Fixture agency'}],shifts:[reviewShift]};
  const linked=await render(h(MemoryRouter,{initialEntries:[base+'/factory-timecards?view=review#factory-review-'+worker]},h(ForemanReviewPanel,{access,initial:verified})));
  assert.match(linked,/<dialog/);
  assert.match(linked,/Zapis z telefonu/);
  assert.match(linked,/Odrzuć prośbę/);
  assert.doesNotMatch(linked,/Potwierdź faktyczne godziny/);
  assert.match(direct,/aria-current="page"[^>]*href="[^"]+view=attendance[^"]*"/);
 }finally{await vite.close();globalThis.location=originalLocation;globalThis.document=originalDocument;globalThis.window=originalWindow}
});

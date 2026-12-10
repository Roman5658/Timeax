import {payslipIssueMessage} from '../src/hosted/payslip-issue-copy.ts';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {simpleTimecardDefaults,blankSimplePay,buildSimpleIssuePlan,existingSimpleValues,issueSimplePlans,SIMPLE_PAY_NOTE,simplePayValues,simpleSavedGrossRate,simpleSourceGroups,scopeSimplePayslipGroups} from '../src/hosted/payslips-send.ts';

const id=x=>'17000000-0000-4000-8000-'+String(x).padStart(12,'0');
const org=id(1),agency=id(2),west=id(3),east=id(4),one=id(11),two=id(12),three=id(13),group=id(14);
const from='2026-11-01',to='2026-11-30';
const source=(workerKey,index,location=west,sourceId=id(9))=>({
 agencyId:org,kind:'internal',sourceId,siteId:location,siteName:location===west?'West':'East',dateFrom:from,dateTo:to,workerKey,paidMinutes:6000,
 rows:Array.from({length:10},(_,i)=>({id:id(index+i),membershipId:workerKey,revision:1,data:{localDate:'2026-11-'+String(i+1).padStart(2,'0'),paidMinutes:600,startAt:'a',endAt:'b'}}))
});
const a=source(one,100),b=source(two,200),c=source(three,300),foreign=source(one,400,east,id(10));
const rate=(member,cents,serial,basis='gross',effective_on=from,group_id=null)=>({id:id(serial),member_id:member,group_id,effective_on,basis,cents});
const context=(overrides={})=>({role:'agency_admin',organizationId:org,membershipId:agency,settings:{enabled:true},sources:[a,b,c,foreign],
 drafts:[],published:[],rates:[rate(one,3000,501),rate(two,2900,502),rate(null,3500,503,'gross','2026-11-04',group),rate(three,3700,504,'net')],
 groupAssignments:[{member_id:one,group_id:group,effective_on:from}],...overrides});
const deductions={deductions:[{name:'PIT',amount:'100'},{name:'Other actual adjustment',amount:'200'}]};
const chosen=(c)=>simpleSourceGroups(c).find(g=>g.siteName==='West');
const payPlan=(c=context())=>buildSimpleIssuePlan(chosen(c),c,new Map([[one,deductions],[two,blankSimplePay()]]));
const makeDraft=(target,suffix=1)=>({id:id(600+suffix),agency_id:org,member_id:target.source.workerKey,kind:target.source.kind,source_id:target.source.sourceId,
 source:target.source,source_sha256:'exact-source-'+suffix,rate_snapshot:target.rates,assignee_id:null,revision:1,calculation:null});
const makeCalc=(plan)=>({...plan.pay.values,...{grossCents:plan.pay.grossCents,netCents:plan.pay.netCents,deductionCents:plan.pay.deductionCents},
 paidMinutes:plan.target.source.paidMinutes,rateSnapshot:plan.pay.rateSnapshot,method:'actual-canonical-v1',currency:'PLN'});
const fakeIssue=d=>({id:d.id,document:{source:d.source,calculation:d.calculation,sourceSha256:d.source_sha256}});

test('separate exact archived tab cards; actual saved hours and independently effective gross rates determine gross and net',()=>{
 const ctx=context(),groups=simpleSourceGroups(ctx),g=chosen(ctx);
 assert.equal(groups.length,2);
 assert.equal(g.targets.length,3);
 assert.equal(g.targets.find(x=>x.source.workerKey===three).rates,undefined);
 const [x,y]=payPlan(ctx);
 assert.equal(x.pay.values.mode,'saved-rates');
 assert.equal(x.pay.grossCents,300000);assert.equal(x.pay.netCents,270000);
 assert.equal(y.pay.grossCents,290000);assert.equal(y.pay.netCents,290000);
 assert.ok(x.target.rates.every(r=>r.cents===3000&&r.scope==='individual'));
 assert.ok(y.target.rates.every(r=>r.cents===2900));
 assert.equal(simplePayValues(x.target,{deductions:[{name:'',amount:'100'}]}),undefined);
 assert.equal(simplePayValues(x.target,{deductions:[{name:'Exceeds amount',amount:'3000.01'}]}),undefined);
 assert.equal(simpleSourceGroups(context({role:'worker'})).length,0);
 const groupsOnly=context({rates:[rate(null,3100,503,'gross',from,group)]});
 assert.equal(chosen(groupsOnly).targets[0].rates[0].scope,'group');
});

test('current multi-rate by each date; changed source/rate/draft, overlapping issued period, delegated/legacy do not enter simple send',()=>{
 const ctx=context(),g=chosen(ctx);
 const updatedRate=context({rates:[...ctx.rates,rate(one,3200,505,'gross','2026-11-06')]});
 const next=chosen(updatedRate).targets[0];assert.equal(simplePayValues(next,deductions).grossCents,310000);
 const selection=new Map([[one,deductions]]);
 assert.equal(buildSimpleIssuePlan(g,updatedRate,selection),undefined);
 const sourceChange={...a,rows:a.rows.map((r,i)=>i===0?{...r,revision:2}:r)};
 assert.equal(buildSimpleIssuePlan(g,context({sources:[sourceChange,b]}),selection),undefined);
 const frozen=makeDraft(g.targets[0]);
 assert.equal(chosen(context({drafts:[{...frozen,assignee_id:id(99)}]})).targets.some(x=>x.source.workerKey===one),false);
 assert.equal(chosen(context({drafts:[{...frozen,calculation:{mode:'gross-total',note:'manual history'}}]})).targets.some(x=>x.source.workerKey===one),false);
 assert.equal(chosen(context({published:[{document:{source:{...a,sourceId:id(991)}}}]})).targets.some(x=>x.source.workerKey===one),false);
 const resumed={...frozen,calculation:makeCalc(payPlan()[0]),revision:2};
 const fresh=context({drafts:[resumed]});
 assert.equal(existingSimpleValues(chosen(fresh).targets[0].draft).deductions[0].amount,'100.00');
 assert.deepEqual(existingSimpleValues(undefined),blankSimplePay());
 assert.equal(buildSimpleIssuePlan(g,fresh,selection),undefined);
 assert.equal(buildSimpleIssuePlan(chosen(fresh),fresh,selection).length,1);
});

test('one action uses exact receipts in create/save/issue sequence, and rate/issue mismatch never confirms delivery',async()=>{
 const plan=payPlan();
 let seq=0;
 const operation=()=>id(900+ ++seq);
 function fixture({badCreate=false,badIssue=false}={}){
  const calls=[],drafts=new Map();
  return {calls,call:async(action,body)=>{
   calls.push([action,body]);
   if(action==='create'){
    const p=plan.find(x=>x.target.source.workerKey===body.memberId),d=makeDraft(p.target,p===plan[0]?1:2);
    if(badCreate&&p===plan[0])d.rate_snapshot=d.rate_snapshot.map(r=>({...r,cents:r.cents+1}));
    drafts.set(d.id,{d,p});return d;
   }
   const row=drafts.get(body.id);
   if(action==='save'){assert.deepEqual(body.values,row.p.pay.values);row.d={...row.d,revision:2,calculation:makeCalc(row.p)};return row.d;}
   assert.equal(body.confirmed,true);
   const issued=fakeIssue(row.d);
   if(badIssue&&row.p===plan[0])issued.document.sourceSha256='different-checksum';
   return issued;
  }};
 }
 const success=fixture();
 assert.deepEqual(await issueSimplePlans(plan,success.call,v=>v,operation),[{memberId:one,status:'issued'},{memberId:two,status:'issued'}]);
 assert.deepEqual(success.calls.map(([x])=>x),['create','save','issue','create','save','issue']);
 const create=fixture({badCreate:true});
 assert.deepEqual(await issueSimplePlans(plan,create.call,v=>v,operation),[{memberId:one,status:'uncertain'},{memberId:two,status:'notAttempted'}]);
 assert.deepEqual(create.calls.map(([x])=>x),['create']);
 const issued=fixture({badIssue:true});
 assert.deepEqual(await issueSimplePlans(plan,issued.call,v=>v,operation),[{memberId:one,status:'uncertain'},{memberId:two,status:'notAttempted'}]);
 assert.deepEqual(issued.calls.map(([x])=>x),['create','save','issue']);
 assert.match(SIMPLE_PAY_NOTE,/zapis/);
});

test('notification destination verifies an exact own receipt before opening; simple send translations are complete',()=>{
 const src=p=>readFileSync(new URL('../src/'+p,import.meta.url),'utf8');
 const page=src('hosted/PayslipsPage.tsx');
 assert.match(page,/loadedWorkerPayslip\(scope,organizationId,readId\)/);
 assert.match(src('hosted/worker-payslip-open.ts'),/p\.id===id&&p\.document\.source\.agencyId===org&&p\.document\.source\.workerKey===context\.membershipId/);
 assert.match(page,/receipt\.id!==readId\|\|scope\.role==='worker'&&receipt\.document\.source\.workerKey!==scope\.membershipId/);
 assert.match(page,/onPublicationOpened\(receipt\.id\)/);
 assert.match(page,/id=\{'payslip-'\+document\.id\}/);
 for(const lang of ['en','pl','ru','uk']){
  const simple=JSON.parse(src('i18n/locales/'+lang+'.json')).canonicalPayslips.simple;
  for(const key of ['title','intro','source','send','rateDistinction','setOfficialRate','missingRates','confirmation','result'])assert.ok(simple[key]);
 }
});

test('an explicit draft-only rate covers missing, net-only and mixed snapshots, while no edit preserves recorded rates',()=>{
 const ctx=context(), g=chosen(ctx), first=g.targets.find(x=>x.source.workerKey===one), noGross=g.targets.find(x=>x.source.workerKey===three);
 assert.equal(simpleSavedGrossRate(first),'30.00');
 assert.equal(simpleSavedGrossRate(noGross),undefined);
 assert.equal(simplePayValues(noGross,blankSimplePay()),undefined);
 assert.equal(simplePayValues(noGross,{...blankSimplePay(),grossRateOverride:'29'}).netCents,290000);
 const absent=chosen(context({rates:[]})).targets[0];
 assert.equal(simplePayValues(absent,{...blankSimplePay(),grossRateOverride:'29,01'}).grossCents,290100);
 const edited=simplePayValues(first,{...deductions,grossRateOverride:'33'});
 assert.equal(edited.grossCents,330000);
 assert.equal(edited.netCents,300000);
 assert.equal(edited.values.mode,'gross-rate');
 assert.equal(edited.values.amountCents,3300);
 assert.deepEqual(edited.rateSnapshot,[]);
 for(const value of ['', '0', '-29','29.001','10000.01','1e3'])
  assert.equal(simplePayValues(first,{...deductions,grossRateOverride:value}),undefined);
 const mixedCtx=context({rates:[...ctx.rates,rate(one,3200,505,'gross','2026-11-06')]});
 const mixed=chosen(mixedCtx).targets[0];
 assert.equal(simpleSavedGrossRate(mixed),undefined);
 assert.equal(simplePayValues(mixed,deductions).values.mode,'saved-rates');
 assert.equal(simplePayValues(mixed,deductions).grossCents,310000);
 assert.equal(simplePayValues(mixed,{...deductions,grossRateOverride:'33'}).grossCents,330000);
});

test('interrupted gross-rate draft resumes idempotently with its stored override, without adopting legacy or weakening receipt',async()=>{
 const ctx=context({rates:[]}), g=chosen(ctx), input={...deductions,grossRateOverride:'33'};
 const [plan]=buildSimpleIssuePlan(g,ctx,new Map([[one,input]]));
 const created=makeDraft(g.targets[0]);
 created.rate_snapshot=[]; // no pre-existing gross rates
 const saved={...created,revision:2,calculation:makeCalc(plan)};
 const calls=[];let seq=0;
 const freshId=()=>id(901+seq++);
 const first=await issueSimplePlans([plan],async(action,body)=>{
  calls.push(action);
  if(action==='create')return created;
  if(action==='save'){assert.equal(body.values.amountCents,3300);return saved}
  throw Error('unavailable');
 },v=>v,freshId);
 assert.deepEqual(first,[{memberId:one,status:'uncertain'}]);
 assert.deepEqual(calls,['create','save','issue']);
 const fresh=context({rates:[],drafts:[saved]});
 const t=chosen(fresh).targets[0];
 assert.deepEqual(existingSimpleValues(t.draft),{grossRateOverride:'33.00',
  deductions:[{name:'PIT',amount:'100.00'},{name:'Other actual adjustment',amount:'200.00'}]});
 const resumed=buildSimpleIssuePlan(chosen(fresh),fresh,new Map([[one,existingSimpleValues(t.draft)]]));
 const retries=[];
 assert.deepEqual(await issueSimplePlans(resumed,async(action,body)=>{
  retries.push(action);assert.equal(body.revision,2);return fakeIssue(saved);
 },v=>v,freshId),[{memberId:one,status:'issued'}]);
 assert.deepEqual(retries,['issue']);
 assert.deepEqual(await issueSimplePlans(resumed,async()=>{const receipt=fakeIssue(saved);receipt.document.calculation={...saved.calculation,amountCents:3000};return receipt},v=>v,freshId),
  [{memberId:one,status:'uncertain'}]);
 const stale={...a,rows:a.rows.map((r,i)=>i===0?{...r,revision:2}:r)};
 assert.equal(buildSimpleIssuePlan(chosen(fresh),{...fresh,sources:[stale,b]},new Map([[one,input]])),undefined);
 const legacy=context({rates:[],drafts:[{...saved,calculation:{...saved.calculation,note:'Prior legacy note'}}]});
 assert.equal(chosen(legacy).targets.some(t=>t.source.workerKey===one),false);
});

test('prepare stores drafts without publishing and publish only issues unchanged saved drafts',async()=>{
 const ctx=context({rates:[]}), display=chosen(ctx), input={...deductions,grossRateOverride:'33'};
 const [plan]=buildSimpleIssuePlan(display,ctx,new Map([[one,input]]));
 const d={...makeDraft(plan.target),rate_snapshot:[]};
 const saved={...d,revision:2,calculation:makeCalc(plan)};
 const calls=[];
 const write=async(action,body)=>{calls.push([action,body]);return action==='create'?d:action==='save'?saved:fakeIssue(saved)};
 assert.deepEqual(await issueSimplePlans([plan],write,x=>x,undefined,'prepare'),[{memberId:one,status:'saved'}]);
 assert.deepEqual(calls.map(([action])=>action),['create','save']);
 const fresh=context({rates:[],drafts:[saved]});
 const [ready]=buildSimpleIssuePlan(chosen(fresh),fresh,new Map([[one,existingSimpleValues(saved)]]));
 calls.length=0;
 assert.deepEqual(await issueSimplePlans([ready],write,x=>x,undefined,'publish'),[{memberId:one,status:'issued'}]);
 assert.deepEqual(calls.map(([action])=>action),['issue']);
 assert.equal(calls[0][1].confirmed,true);
 calls.length=0;
 assert.deepEqual(await issueSimplePlans([plan],write,x=>x,undefined,'publish'),[{memberId:one,status:'conflict'}]);
 const changed=buildSimpleIssuePlan(chosen(fresh),fresh,new Map([[one,{...input,grossRateOverride:'44'}]]));
 assert.deepEqual(await issueSimplePlans(changed,write,x=>x,undefined,'publish'),[{memberId:one,status:'conflict'}]);
 assert.equal(calls.length,0);
});

test('sent-only periods remain available for review without permitting any additional issue',()=>{
 const ctx=context({sources:[a],published:[{document:{source:a}}]});
 assert.deepEqual(simpleSourceGroups(ctx),[]);
 const [review]=simpleSourceGroups(ctx,true);
 assert.equal(review.siteId,west);
 assert.equal(review.dateTo,to);
 assert.deepEqual(review.targets,[]);
 assert.equal(buildSimpleIssuePlan(review,ctx,new Map([[one,deductions]])),undefined);
 assert.deepEqual(simpleSourceGroups({...ctx,role:'worker'},true),[]);
});

test('unavailable December timecard never selects the only eligible November timecard at the same site',()=>{
 const decemberId=id(20),november=simpleSourceGroups(context({sources:[a,b]}),true);
 assert.equal(november.length,1);
 assert.deepEqual(scopeSimplePayslipGroups(november,decemberId),[]);
 assert.deepEqual(scopeSimplePayslipGroups(november,''),[]);
 assert.equal(scopeSimplePayslipGroups(november,null),november);
 const december={...a,sourceId:decemberId,dateFrom:'2026-12-01',dateTo:'2026-12-31',
  rows:a.rows.map(r=>({...r,data:{...r.data,localDate:r.data.localDate.replace('2026-11','2026-12')}}))};
 const both=simpleSourceGroups(context({sources:[a,b,december]}),true);
 const opened=scopeSimplePayslipGroups(both,decemberId);
 assert.equal(opened.length,1);assert.equal(opened[0].dateFrom,'2026-12-01');
 assert.deepEqual(scopeSimplePayslipGroups([...both,...opened],decemberId),[]);
});

test('new payslips inherit the effective gross terms of one monthly timecard and keep manual overrides',()=>{
 const t=chosen(context()).targets[0], setting={workerId:one,effectiveMonth:'2026-10',basis:'gross',rateCents:3100,deductions:[{name:'Transport',cents:12550}],revision:1};
 const newer={...setting,effectiveMonth:'2026-12',rateCents:4100,deductions:[]};
 const another={...setting,workerId:two,rateCents:4300};
 const seeded=simpleTimecardDefaults(t.source,[setting,newer,another],[a,b,c]);
 assert.deepEqual(seeded.input,{grossRateOverride:'31.00',deductions:[{name:'Transport',amount:'125.50'}]});
 assert.equal(simplePayValues(t,seeded.input).netCents,297450);
 assert.equal(simplePayValues(t,{grossRateOverride:'32.00',deductions:[]}).netCents,320000);
 const duplicate=simpleTimecardDefaults(t.source,[setting],[a,foreign]);
 assert.equal(duplicate.skippedDeductions,true);assert.deepEqual(duplicate.input.deductions,blankSimplePay().deductions);
 const partial={...t.source,dateTo:'2026-11-15'};
 assert.equal(simpleTimecardDefaults(partial,[setting],[partial]).skippedDeductions,false);
 const later={...foreign,dateFrom:'2026-11-16'};
 assert.equal(simpleTimecardDefaults(partial,[setting],[partial,later]).skippedDeductions,true);
 const leap={...t.source,dateFrom:'2028-02-01',dateTo:'2028-02-29',rows:[{data:{localDate:'2028-02-18'}}]};
 assert.equal(simpleTimecardDefaults(leap,[setting],[leap]).skippedDeductions,false);
});

test('monthly payslip retains the draft and explains a shift that ends later in Warsaw',async()=>{
 const end=Date.now()+3600000;
 const source={...a,kind:'factory',factoryMonthly:true,rows:a.rows.map((r,i)=>i===0?{...r,data:{...r.data,endAt:new Date(end).toISOString()}}:r)};
 const original=payPlan()[0],target={...original.target,source};
 const plan={...original,target:{...target,draft:{...makeDraft(target),calculation:makeCalc({...original,target})}}};
 let called=false;
 const out=await issueSimplePlans([plan],async()=>{called=true;throw Error('unexpected write')},v=>v,undefined,'publish');
 assert.equal(called,false);
 assert.deepEqual(out,[{memberId:one,status:'conflict',reason:'future-shift',readyAt:end}]);
 assert.match(payslipIssueMessage('ru','future-shift',Date.parse('2026-12-10T13:00:00Z')),/14:00/);
});
test('recognized month readiness conflict survives the send workflow',async()=>{
 const plan=payPlan()[0],target=plan.target;
 const ready={...plan,target:{...target,draft:{...makeDraft(target),calculation:makeCalc(plan)}}};
 const out=await issueSimplePlans([ready],async()=>{throw Error('factory-timesheet-not-ready')},x=>x,undefined,'publish');
 assert.deepEqual(out,[{memberId:one,status:'conflict',reason:'factory-timesheet-not-ready'}]);
});


test('compact staff context retains exact prior-issued guard with no documents loaded',()=>{
 const sourceContext=context();
 const issued={document:{source:{...a,sourceId:id(97),kind:'internal'}}};
 const legacy={...sourceContext,published:[issued]};
 const compact={...sourceContext,published:[],staffPublicationArchive:true,issuedSources:[{kind:a.kind,sourceId:a.sourceId,workerKey:a.workerKey}]};
 assert.deepEqual(simpleSourceGroups(compact,true),simpleSourceGroups(legacy,true));
 assert.equal(buildSimpleIssuePlan(chosen(sourceContext),compact,new Map([[a.workerKey,deductions]])),undefined);
 assert.ok(buildSimpleIssuePlan(chosen(compact),compact,new Map([[b.workerKey,blankSimplePay()]])));
});

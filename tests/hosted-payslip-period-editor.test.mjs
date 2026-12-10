import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {getDraftRatePeriodCopy,impliedPeriodEnd,monthlyDraftRateWindow,shiftRateDay} from '../src/hosted/draft-rate-period-editor.ts';

test('dated-rate UI scopes full calendar months only to connected-factory payroll',()=>{
 const source={kind:'factory',factoryMonthly:true,dateFrom:'2028-02-01',dateTo:'2028-02-29'};
 assert.deepEqual(monthlyDraftRateWindow(source),{from:'2028-02-01',to:'2028-02-29'});
 for(const invalid of [{...source,kind:'internal'},{...source,factoryMonthly:false},{...source,dateFrom:'2028-02-02'},
  {...source,dateTo:'2028-02-28'},{...source,dateFrom:'2028-13-01'},{...source,dateTo:'2028-03-01'},undefined])
  assert.equal(monthlyDraftRateWindow(invalid),undefined);
 assert.equal(shiftRateDay('2028-02-29',1),'2028-03-01');
 assert.equal(shiftRateDay('2026-02-29',1),undefined);
 const window=monthlyDraftRateWindow(source),rates=[{from:source.dateFrom,rate:'30'},{from:'2028-02-15',rate:'34'}];
 assert.equal(impliedPeriodEnd(rates,0,window),'2028-02-14');
 assert.equal(impliedPeriodEnd(rates,1,window),'2028-02-29');
 assert.equal(impliedPeriodEnd([{from:'2028-02-01',rate:'30'},{from:'2028-02-01',rate:'34'}],0,window),undefined);
});
test('individual editor renders inclusive date fields and does not flatten dated drafts in batch edits',()=>{
 const source=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
 const component=source('src/hosted/PayslipDatedRateFields.tsx'),send=source('src/hosted/SimplePayslipSend.tsx'),generic=source('src/hosted/PayslipDraftEditor.tsx');
 assert.match(component,/c\.start[^\n]*type="date"[^\n]*value=\{range\.from\}/);
 assert.match(component,/c\.end[^\n]*type="date"[^\n]*value=\{range\.to\}/);
 assert.match(send,/factoryRatePeriodsEnabled===true\?monthlyDraftRateWindow\(editTarget\?\.source\)/);
 assert.match(send,/rangesFromDatedRates\(source\.dateFrom\.slice\(0,7\),prior\.datedGrossRates\)/);
 assert.match(send,/datedRatesFromRanges\(target\.source\.dateFrom\.slice\(0,7\),current\.input\.grossRateOverride/);
 assert.match(send,/:original\.datedGrossRates/);
 assert.match(generic,/base\.ratePeriods:undefined/);
 assert.match(generic,/payPreview\(d\.source\.paidMinutes,rateSnapshot,values\)/);
 const css=source('src/styles/payslips.css');
 assert.match(css,/@media\(min-width:901px\)\{\s*\.agency-book\.agency-book--adjacent\.payroll-book/);
 assert.match(css,/left:clamp\(\.75rem,var\(--book-left\),calc\(100dvw - var\(--payroll-book-width\) - \.75rem\)\)/);
 for(const language of ['ru','pl','uk','en']){
  const copy=getDraftRatePeriodCopy(language);
  assert.notEqual(copy.start,copy.end);assert.ok(copy.pending&&copy.baseThrough);
 }
});

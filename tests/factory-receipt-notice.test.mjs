
import assert from 'node:assert/strict';
import test from 'node:test';
import {factoryReceiptAnchor,factoryReceiptTarget,validFactoryReceiptNotice} from '../src/hosted/factory-receipt-notice.ts';
import {bellTarget,bellPreviewDestination} from '../src/hosted/notification-navigation.ts';
const id='a0000000-0000-4000-8000-000000000001';
test('received timesheet notice opens the exact factory receipt, not the general Messages page',()=>{
 const anchor=factoryReceiptAnchor(id);
 assert.equal(bellTarget('#'+anchor),anchor);
 assert.equal(bellPreviewDestination({anchor}),'factory-timecards#'+anchor);
 assert.equal(factoryReceiptTarget('#'+anchor),id);
 assert.equal(factoryReceiptTarget('#'+anchor+'/../../'),undefined);
 assert.equal(factoryReceiptTarget('#payslip-'+id),undefined);
});
test('inbox only renders valid, non-inverted timesheet receipt metadata',()=>{
 const notice={id,receivedAt:'2026-12-10T09:00:00Z',from:'2026-12-01',to:'2026-12-10',site:'Fixture site',read:false};
 assert.equal(validFactoryReceiptNotice(notice),true);
 assert.equal(validFactoryReceiptNotice({...notice,from:'2026-02-30'}),false);
 assert.equal(validFactoryReceiptNotice({...notice,to:'2026-11-30'}),false);
 assert.equal(validFactoryReceiptNotice({...notice,id:id+'suffix'}),false);
});

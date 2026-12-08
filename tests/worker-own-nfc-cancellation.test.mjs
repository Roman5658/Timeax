import test from 'node:test';
import assert from 'node:assert/strict';
import {workerCalendarRecords} from '../src/hosted/worker-calendar-data.ts';

const shift={
 id:'own-shift',membershipId:'worker-a',worksiteId:'riello',worksiteName:'Riello',revision:1,state:'recorded',
 workerCanCancel:true,data:{localDate:'2026-12-08',startTime:'06:00',endTime:'14:00'},
};
const changes=({row={},membershipId='worker-a',manualEntry=false,context={}}={})=>workerCalendarRecords({
 organizationId:'agency',membershipId,
 internal:{organizationId:'agency',membershipId:'worker-a',role:'worker',workerShiftEdit:true,
  worksites:[{id:'riello',manualEntry}],shifts:[{...shift,...row}],...context},
}).shifts;
test('own NFC shift with server approval is cancellable without enabling manual entry or editing',()=>{
 const [own]=changes();
 assert.equal(own.cancellable,true);
 assert.equal(own.editable,false);
 assert.equal(own.revision,1);
});
test('calendar cannot grant cancellation through manual mode or expose foreign and archived shifts',()=>{
 assert.equal(changes({manualEntry:true,row:{workerCanCancel:false}})[0].cancellable,false);
 assert.equal(changes({row:{state:'archived'}})[0].cancellable,false);
 assert.deepEqual(changes({row:{membershipId:'worker-b'}}),[]);
 assert.deepEqual(changes({membershipId:'worker-b'}),[]);
 assert.equal(changes({context:{workerShiftEdit:false}})[0].cancellable,undefined);
});
test('pending correction is preserved so the delete control remains hidden during review',()=>{
 const [own]=changes({context:{reviewRequests:[{state:'pending',targetShiftId:'own-shift'}]}});
 assert.equal(own.pendingCorrection,true);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {defaultCheckoutDate,factoryActualEnd} from '../src/hosted/factory-payroll-checkout.ts';
const day='2026-12-10', at='2026-12-10T07:00:00Z';
const shift={data:{localDate:day,startAt:'2026-12-10T05:00:00Z',startTime:'06:00',endTime:'14:00',breakMinutes:0}};
test('show the end in advance but accept only elapsed actual checkout at payroll approval',()=>{
 assert.equal(factoryActualEnd(shift,{day,time:'14:00'},Date.parse(at)),undefined);
 assert.equal(factoryActualEnd(shift,{day,time:'12:00'},Date.parse('2026-12-10T11:00:00Z')),'2026-12-10T11:00:00.000Z');
 assert.equal((Date.parse(factoryActualEnd(shift,{day,time:'12:00'},Infinity))-Date.parse(shift.data.startAt))/3_600_000,6);
 assert.equal(factoryActualEnd(shift,{day,time:'06:00'},Infinity),undefined);
 assert.equal(factoryActualEnd({...shift,data:{...shift.data,breakMinutes:30}},{day,time:'06:15'},Infinity),undefined);
 assert.equal(defaultCheckoutDate({...shift,data:{...shift.data,startTime:'22:00',endTime:'06:00'}}),'2026-12-11');
});

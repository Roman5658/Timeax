import test from 'node:test';
import assert from 'node:assert/strict';
import {capacityForExtras,standardPackages,packageTotal,quoteAdditionalSeats,netFromGross,subscriptionTrialDays,promotionalGross} from '../src/modules/subscriptions/domain/package-pricing.ts';

test('only the 30-seat plan gets up to 10 extras, standard prices stay gross',()=>{
 assert.deepEqual(standardPackages.map(p=>[p.seats,p.gross,capacityForExtras(p.seats)]),[[30,21900,10],[50,33900,3],[100,59900,3],[200,104900,3],[500,229900,3],[1000,399900,0]]);
 const [small,next]=standardPackages;
 assert.deepEqual(packageTotal(small,4),{seats:34,gross:23860});
 assert.deepEqual(packageTotal(small,10),{seats:40,gross:26800});
 assert.throws(()=>packageTotal(small,11),RangeError);
 assert.throws(()=>packageTotal(next,4),RangeError);
 assert.equal(capacityForExtras(31),0);
});
test('separate active subscription add-ons respect previous purchases',()=>{
 assert.equal(quoteAdditionalSeats(null,1),null);
 const active={status:'paid-active',baseSeats:30,extraSeats:7};
 assert.deepEqual(quoteAdditionalSeats(active,3),{quantity:3,extraSeats:10,seats:40,monthlyGross:1470});
 assert.equal(quoteAdditionalSeats(active,4),null);
 assert.equal(quoteAdditionalSeats({...active,baseSeats:50},1),null);
 assert.equal(quoteAdditionalSeats({...active,baseSeats:1000,extraSeats:0},1),null);
});
test('VAT and existing pilot terms remain consistent',()=>{
 assert.equal(netFromGross(21900),17805);
 assert.equal(netFromGross(26800),21789);
 assert.equal(subscriptionTrialDays,14);
 assert.deepEqual([0,1,2,3].map(n=>promotionalGross(21900,50,n)),[10950,10950,10950,21900]);
});

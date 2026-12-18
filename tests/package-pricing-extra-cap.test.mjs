import test from 'node:test';
import assert from 'node:assert/strict';
import {capacityForExtras,capacityAgainstRoster,standardPackages,packageTotal,initialSubscriptionQuote,quoteAdditionalSeats,netFromGross,subscriptionTrialDays,promotionalGross} from '../src/modules/subscriptions/domain/package-pricing.ts';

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
 assert.deepEqual(quoteAdditionalSeats(active,3),{quantity:3,extraSeats:10,seats:40,monthlyGross:1470,recurringGross:26800});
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

test('initial order includes extras; later purchases yield the same recurring total',()=>{
 const [small,next]=standardPackages;
 assert.deepEqual(initialSubscriptionQuote(small,4),{seats:34,gross:23860,baseGross:21900,extraSeats:4,extrasGross:1960});
 assert.deepEqual(initialSubscriptionQuote(small,0),{seats:30,gross:21900,baseGross:21900,extraSeats:0,extrasGross:0});
 assert.equal(initialSubscriptionQuote(next,3).gross,35370);
 const later=quoteAdditionalSeats({status:'paid-active',baseSeats:30,extraSeats:0},4);
 assert.equal(later.monthlyGross,1960);
 assert.equal(later.recurringGross,initialSubscriptionQuote(small,4).gross);
 assert.equal(netFromGross(later.recurringGross),19398);
});

test('free seats are projected only against a verified roster and exact selected capacity',()=>{
 assert.deepEqual(capacityAgainstRoster(34,12),{available:22,shortfall:0});
 assert.deepEqual(capacityAgainstRoster(30,30),{available:0,shortfall:0});
 assert.deepEqual(capacityAgainstRoster(30,34),{available:0,shortfall:4});
 assert.deepEqual(capacityAgainstRoster(30,0),{available:30,shortfall:0});
 for(const unavailable of [null,NaN,-1,1.5])assert.equal(capacityAgainstRoster(30,unavailable),null);
});

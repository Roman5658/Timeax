import {test} from 'node:test';
import assert from 'node:assert/strict';
import {factoryOwnSeatEstimate as estimate} from '../src/modules/subscriptions/domain/factory-seat-estimate.mjs';
const org='factory',member='admin',now=Date.parse('2026-12-18T18:00:00Z');
const worker=(membershipId,organizationId=org,worksiteId='site')=>({membershipId,organizationId,worksiteId,role:'worker',state:'active',startsAt:'2026-12-01T12:00:00Z'});
const setup={memberships:[{id:member,organizationId:org,kind:'factory',role:'factory_admin'}],worksites:[{id:'site',ownerKind:'factory',ownerId:org,organizationId:org,role:'factory_admin'}],assignments:[worker('a'),worker('b'),worker('a'),...Array.from({length:30},(_,i)=>worker('agency-'+i,'agency')),worker('branch','same-nip-branch'),worker('wrong-site',org,'site-elsewhere'),{...worker('future'),startsAt:'2027-01-01T00:00:00Z'},{...worker('gone'),endsAt:'2026-12-17T00:00:00Z'}]};
test('two own workers, not 30 connected agency workers or a same-NIP branch, use the factory plan',()=>{
 const own=estimate(setup,org,member,now);assert.equal(own,2);assert.equal(30-own,28);
});
test('unknown or wrongly scoped roster never implies every seat is free',()=>{
 assert.equal(estimate(undefined,org,member,now),null);assert.equal(estimate(setup,org,'different-member',now),null);
 assert.equal(estimate({...setup,assignments:[{...worker('a'),startsAt:''}]},org,member,now),null);
});

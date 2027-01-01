import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {clearReadCache,dropCachedRead,getCachedRead,readCacheFreshMs,readCacheKey,readCacheMaxAgeMs,setCachedRead} from '../src/hosted/read-cache.ts';

const org='73000000-0000-4000-8000-000000000002',member='73000000-0000-4000-8000-000000000003';
test('cabinet snapshot is fresh briefly, then stale, then gone',()=>{
 clearReadCache();
 const key=readCacheKey('agency-setup',org,member),now=1_700_000_000_000;
 assert.equal(getCachedRead(key,now),undefined);
 setCachedRead(key,{rows:1},now);
 assert.deepEqual(getCachedRead(key,now+readCacheFreshMs),{data:{rows:1},fresh:true});
 assert.deepEqual(getCachedRead(key,now+readCacheFreshMs+1),{data:{rows:1},fresh:false});
 assert.equal(getCachedRead(key,now+readCacheMaxAgeMs+1),undefined);
});
test('snapshots never cross workspace, member, read or month scope',()=>{
 clearReadCache();
 const now=1_700_000_000_000,key=readCacheKey('agency-internal-hours',org,member,'2026-12');
 setCachedRead(key,'hours',now);
 for(const other of [
  readCacheKey('agency-factory-hours',org,member,'2026-12'),
  readCacheKey('agency-internal-hours','73000000-0000-4000-8000-000000000004',member,'2026-12'),
  readCacheKey('agency-internal-hours',org,'73000000-0000-4000-8000-000000000005','2026-12'),
  readCacheKey('agency-internal-hours',org,member,'2026-11'),
 ])assert.equal(getCachedRead(other,now),undefined);
 dropCachedRead(key);
 assert.equal(getCachedRead(key,now),undefined);
});
test('agency overview paints the snapshot, revalidates and self-retries on wake',()=>{
 const overview=readFileSync(new URL('../src/hosted/AgencyOverview.tsx',import.meta.url),'utf8');
 assert.match(overview,/getCachedRead<T>\(key\)/);
 assert.match(overview,/setCachedRead\(key,data\)/);
 assert.match(overview,/dropCachedRead\(key\)/);
 assert.match(overview,/addEventListener\('online',wake\)/);
 assert.match(overview,/addEventListener\('visibilitychange',wake\)/);
 // Stale data survives a failed refresh instead of blanking the section.
 assert.match(overview,/data:current\.key===key\?current\.data/);
});

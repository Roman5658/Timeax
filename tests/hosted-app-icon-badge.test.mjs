import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {foregroundBadgeCount,updateTimeaxAppBadge} from '../src/hosted/app-icon-badge.ts';

test('badge mirrors a settled cabinet count but never treats loading as zero',()=>{
 for(const [count,ready,error,expected] of [
  [5,true,'',5],[0,true,'',0],[2,false,'loading',undefined],
  [0,false,'unavailable',undefined],[4,false,'login',0],[7,false,'denied',0],
  [-2,true,'',undefined],[0.2,true,'',undefined],
 ])assert.equal(foregroundBadgeCount(count,ready,error),expected);
});

test('native badge is best effort, serial, and clears at zero without touching permissions',async()=>{
 const events=[];
 let release;
 const first=new Promise(done=>{release=done;});
 const api={async setAppBadge(n){events.push(['set',n]);if(n===8)await first;},async clearAppBadge(){events.push(['clear'])}};
 const a=updateTimeaxAppBadge(api,8),b=updateTimeaxAppBadge(api,4),c=updateTimeaxAppBadge(api,0);
 await Promise.resolve();
 assert.deepEqual(events,[['set',8]]);
 release();
 assert.deepEqual(await Promise.all([a,b,c]),[true,true,true]);
 assert.deepEqual(events,[['set',8],['set',4],['clear']]);
 assert.equal(await updateTimeaxAppBadge({},2),false);
 assert.equal(await updateTimeaxAppBadge(api,Number.NaN),false);
 assert.equal(await updateTimeaxAppBadge({async setAppBadge(){throw Error('blocked')}},3),false);
 const onlySet={async setAppBadge(n){events.push(['fallback',n])}};
 assert.equal(await updateTimeaxAppBadge(onlySet,0),true);
 assert.deepEqual(events.at(-1),['fallback',0]);
});

test('active foreman pages expose preferences, only the main bell mirrors the icon, and sign-out clears it',async()=>{
 const source=async name=>readFile(new URL('../src/hosted/'+name,import.meta.url),'utf8');
 const [cabinet,team,settings]=await Promise.all(['HostedCabinet.tsx','TeamWorkflow.tsx','PhonePushSettings.tsx'].map(source));
 assert.match(cabinet,/section==='home'\|\|foreman/);
 assert.match(cabinet,/<TeamBell[^>]+mirrorToAppIcon/);
 assert.match(cabinet,/if\(ok\)\{void updateTimeaxAppBadge\(navigator,0\);navigate\('\/login'/);
 assert.match(team,/mirrorToAppIcon=false/);
 assert.match(team,/updateTimeaxAppBadge\(navigator,badge\)/);
 assert.match(team,/document\.hasFocus\(\)/);
 assert.match(settings,/timeax-push-preference-changed/);
});

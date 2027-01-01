import assert from 'node:assert/strict';
import {test} from 'node:test';
import {bootWakeCopy,formatBootElapsed,resumeBannerCopy,wakeHintAfterSeconds} from '../src/hosted/boot-copy.ts';
import {browserResumeAction,browserResumeGraceMs} from '../src/hosted/pwa-launch.ts';

test('splash shows elapsed time first and explains the wake-up in every language',()=>{
 assert.equal(formatBootElapsed(0,'ru'),'0 с');
 assert.equal(formatBootElapsed(7,'pl'),'7 s');
 assert.equal(formatBootElapsed(59,'uk'),'59 с');
 assert.equal(formatBootElapsed(65,'en'),'1:05');
 assert.equal(formatBootElapsed(600,'ru'),'10:00');
 assert.ok(wakeHintAfterSeconds>=3&&wakeHintAfterSeconds<=6);
 assert.match(bootWakeCopy('ru'),/просыпается/);
 assert.match(bootWakeCopy('ru'),/до минуты/);
 assert.match(bootWakeCopy('pl'),/budzi się/);
 assert.match(bootWakeCopy('uk'),/прокидається/);
 assert.match(bootWakeCopy('en'),/waking up/);
 assert.equal(bootWakeCopy('de'),bootWakeCopy('pl'));
});

test('resume banner copy is built in, without waiting for the dictionary',()=>{
 assert.equal(resumeBannerCopy('ru').open,'Открыть кабинет');
 assert.equal(resumeBannerCopy('pl').open,'Otwórz panel');
 assert.equal(resumeBannerCopy('uk').open,'Відкрити кабінет');
 assert.ok(resumeBannerCopy('en').signedIn.length>0);
});

test('browser entry resumes directly only when fast and untouched',()=>{
 assert.equal(browserResumeAction({elapsedMs:300,interacted:false,pathname:'/'}),'navigate');
 assert.equal(browserResumeAction({elapsedMs:browserResumeGraceMs,interacted:false,pathname:'/login'}),'navigate');
 assert.equal(browserResumeAction({elapsedMs:browserResumeGraceMs+1,interacted:false,pathname:'/'}),'banner');
 assert.equal(browserResumeAction({elapsedMs:300,interacted:true,pathname:'/'}),'banner');
 assert.equal(browserResumeAction({elapsedMs:300,interacted:false,pathname:'/register'}),'drop');
 assert.equal(browserResumeAction({elapsedMs:30_000,interacted:true,pathname:'/workspace/x'}),'drop');
});

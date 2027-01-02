import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {
 ACCOUNTANT_INVITE_KEY,WORKER_INVITE_KEY,clearPendingInvite,normalizeEmailCode,
 normalizeInviteCode,parseWorkerInvitation,readPendingInvite,readRegistrationDraft,
 savePendingInvite,saveRegistrationDraft,
} from '../src/hosted/registration-help.ts';

const storage=()=>{const map=new Map();return{
 getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,String(v)),removeItem:k=>map.delete(k),map};};
const code='a'.repeat(64);

test('email code pasted with spaces or hyphens is normalized',()=>{
 assert.equal(normalizeEmailCode('123 456'),'123456');
 assert.equal(normalizeEmailCode('1234-5678'),'12345678');
 assert.equal(normalizeEmailCode(' 12 34 56 '),'123456');
});

test('worker invitation accepts a bare code or a full Timeax link only',()=>{
 assert.equal(parseWorkerInvitation(code),code);
 assert.equal(parseWorkerInvitation(code.toUpperCase()),code);
 assert.equal(parseWorkerInvitation(`https://timeax.pl/register/worker#invite=${code}`),code);
 assert.equal(parseWorkerInvitation(`https://www.timeax.pl/worker/join?invite=${code}`),code);
 assert.equal(parseWorkerInvitation(`https://example.com/register/worker#invite=${code}`),'');
 assert.equal(parseWorkerInvitation('not-a-code'),'');
 assert.equal(normalizeInviteCode(` ${code.slice(0,32)} ${code.slice(32)} `),code);
});

test('pending invitation survives reload and is cleared after use',()=>{
 const local=storage();
 savePendingInvite(local,WORKER_INVITE_KEY,code);
 assert.equal(readPendingInvite(local,WORKER_INVITE_KEY),code);
 clearPendingInvite(local,WORKER_INVITE_KEY);
 assert.equal(readPendingInvite(local,WORKER_INVITE_KEY),'');
 savePendingInvite(local,ACCOUNTANT_INVITE_KEY,'junk');
 assert.equal(readPendingInvite(local,ACCOUNTANT_INVITE_KEY),'');
 local.setItem(WORKER_INVITE_KEY,'corrupted');
 assert.equal(readPendingInvite(local,WORKER_INVITE_KEY),'');
 assert.equal(local.getItem(WORKER_INVITE_KEY),null);
});

test('registration draft keeps plain fields and never secrets',()=>{
 const session=storage();
 saveRegistrationDraft(session,'draft',{email:'a@b.pl',name:'Firma',nip:'1234563218',
  password:'secret-password',code:'123456',invite:code,token:'x'});
 assert.deepEqual(readRegistrationDraft(session,'draft'),
  {email:'a@b.pl',name:'Firma',nip:'1234563218'});
 assert.doesNotMatch(session.getItem('draft'),/secret|aaaa|"code"|password/);
 saveRegistrationDraft(session,'draft',{email:'',name:''});
 assert.equal(session.getItem('draft'),null);
});

const read=path=>readFile(new URL('../'+path,import.meta.url),'utf8');

test('worker entry: manual invite, saved invite, requirements and support',async()=>{
 const entry=await read('src/hosted/PublicWorkerEntry.tsx');
 assert.match(entry,/ManualInviteEntry/);
 assert.match(entry,/readPendingInvite\(browserStorage\('local'\),WORKER_INVITE_KEY\)/);
 assert.match(entry,/clearPendingInvite\(browserStorage\('local'\),WORKER_INVITE_KEY\)/);
 assert.match(entry,/RequirementsNote kind="worker"/);
 assert.match(entry,/SupportLink/);
 assert.match(entry,/WrongRoleLink/);
});

test('agency registration: requirements before code, draft, password kept on other-field errors',async()=>{
 const step=await read('src/hosted/SelfServiceAgencyStep.tsx');
 assert.match(step,/RequirementsNote kind="agency"/);
 assert.match(step,/saveRegistrationDraft/);
 assert.match(step,/keepPassword=!\[.*invalid-credentials.*invalid-password/s);
 assert.match(step,/SupportLink/);
 assert.match(step,/PASSWORD_RESET_PATH/);
 assert.match(step,/returnTo===\/accountant\/invitation|\/accountant\/invitation/);
});

test('code panel: visible resend timer, normalized paste, email draft, support',async()=>{
 const panel=await read('src/modules/auth/pages/StagingSessionPanel.tsx');
 assert.match(panel,/resendCooldown>0\?" \("\+resendCooldown\+"\)"/);
 assert.match(panel,/normalizeEmailCode\(e\.target\.value\)/);
 assert.match(panel,/maxLength=\{otpLength\+8\}/);
 assert.match(panel,/timeax-auth-email-draft-/);
 assert.match(panel,/SupportLink/);
});

test('auth assistant and support reach factory, leader, accountant and location invites',async()=>{
 for(const path of ['src/hosted/FactoryEnrollmentPage.tsx','src/hosted/TeamWorkflow.tsx',
  'src/hosted/AccountantLinks.tsx','src/hosted/CompanyLocations.tsx']){
  const source=await read(path);
  assert.match(source,/AuthAssistant/,path);
  assert.match(source,/SupportLink/,path);
 }
 const invite=await read('src/hosted/TeamWorkflow.tsx');
 assert.match(invite,/ACCOUNTANT_INVITE_KEY/);
 assert.match(invite,/state=\{\{returnTo:'\/accountant\/invitation'\}\}/);
});

test('approved worker is offered a password; empty cabinets get first steps',async()=>{
 const account=await read('src/hosted/WorkerAccountPage.tsx');
 assert.match(account,/offerWorkerPassword:true/);
 assert.match(account,/FirstStepsChecklist kind="worker"/);
 const cabinet=await read('src/hosted/HostedCabinet.tsx');
 assert.match(cabinet,/FirstStepsChecklist kind="agency"/);
 assert.match(cabinet,/access\.worksites\.length===0/);
});

test('landing and role choice explain who Timeax is for and what is needed',async()=>{
 const landing=await read('src/modules/auth/pages/HostedStartPage.tsx');
 assert.match(landing,/featuresTitle/);
 assert.match(landing,/help\.roleNeeds\.agency/);
 assert.match(landing,/help\.roleNeeds\.worker/);
 const choices=await read('src/components/PublicExperience.tsx');
 assert.match(choices,/help\.roleNeeds\[role\]/);
 assert.match(choices,/help\.wrongChoice/);
});

test('password reset stays wired without revealing account existence',async()=>{
 const form=await read('src/hosted/PasswordResetForm.tsx');
 assert.match(form,/password-reset\//);
 assert.match(form,/Если у этой почты есть аккаунт/);
 assert.match(form,/cool>0/);
 const app=await read('src/hosted/HostedApp.tsx');
 assert.match(app,/PASSWORD_RESET_PATH/);
});

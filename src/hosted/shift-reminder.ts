import {eligibleTeamRecipients,teamUuid,type TeamRecipient} from './team-communication';
import type {TeamContext,TeamEntry} from './team-workflow';

export const shiftReminderCopy={
 en:{title:'Remind workers to log hours',send:'Send reminder',sites:'Productions',workers:'Individual workers',search:'Search',none:'No recipients available.',retry:'Retry remaining',sent:'Sent to {{count}} workers.',failed:'Confirmed for {{count}}. The rest may not have received it. Retry to finish without sending duplicates.',unavailable:'The worker list is unavailable.',preview:'Please enter your working hours in Timeax.',hint:'The reminder appears in Timeax notifications. Workers with phone notifications enabled also receive a push.',selected:'Recipients: {{count}}'},
 ru:{title:'Напомнить о часах',send:'Отправить напоминание',sites:'Производства',workers:'Отдельные работники',search:'Поиск',none:'Нет доступных получателей.',retry:'Повторить оставшимся',sent:'Напоминание отправлено: {{count}}.',failed:'Подтверждена отправка {{count}} получателям. Повтори отправку оставшимся: дубликатов не будет.',unavailable:'Не удалось загрузить список работников.',preview:'Пожалуйста, внесите свои рабочие часы в Timeax.',hint:'Напоминание появится в уведомлениях Timeax. Работники с включёнными уведомлениями также получат пуш.',selected:'Получателей: {{count}}'},
 pl:{title:'Przypomnij o godzinach',send:'Wyślij przypomnienie',sites:'Zakłady',workers:'Wybrani pracownicy',search:'Szukaj',none:'Brak dostępnych odbiorców.',retry:'Ponów dla pozostałych',sent:'Wysłano przypomnienie: {{count}}.',failed:'Potwierdzono wysłanie do {{count}} osób. Ponów pozostałe bez duplikatów.',unavailable:'Lista pracowników jest niedostępna.',preview:'Wpisz swoje godziny pracy w Timeax.',hint:'Przypomnienie pojawi się w powiadomieniach Timeax. Osoby z włączonymi powiadomieniami dostaną również push.',selected:'Odbiorcy: {{count}}'},
 uk:{title:'Нагадати про години',send:'Надіслати нагадування',sites:'Виробництва',workers:'Окремі працівники',search:'Пошук',none:'Немає доступних отримувачів.',retry:'Повторити для решти',sent:'Нагадування надіслано: {{count}}.',failed:'Підтверджено надсилання {{count}} отримувачам. Повторіть для решти без дублікатів.',unavailable:'Список працівників недоступний.',preview:'Будь ласка, внесіть свої робочі години в Timeax.',hint:'Нагадування зʼявиться у сповіщеннях Timeax. Працівники з увімкненими сповіщеннями також отримають пуш.',selected:'Отримувачі: {{count}}'},
} as const;
export const reminderCopy=(lang:string)=>shiftReminderCopy[lang.split('-')[0] as keyof typeof shiftReminderCopy]??shiftReminderCopy.en;
const reminderTexts=new Set<string>(Object.values(shiftReminderCopy).map(c=>c.preview));
export const isShiftReminder=(entry:TeamEntry)=>entry.kind==='message'&&
 typeof entry.payload.text==='string'&&reminderTexts.has(entry.payload.text)&&!entry.payload.replyTo;
export function shiftReminderAudience(value:TeamContext|undefined,organizationId:string,memberId:string){
 if(!value||value.organizationId!==organizationId||value.membershipId!==memberId||value.role!=='agency_admin')return;
 const workers=new Map<string,TeamRecipient>(),allowedSites=new Set(value.sites.map(w=>w.id).filter(teamUuid));
 const sites=new Map<string,{name:string;workers:Set<string>}>();
 for(const r of eligibleTeamRecipients(value,'workers',''))if(teamUuid(r.id)&&Array.isArray(r.worksiteIds))workers.set(r.id,r);
 for(const site of value.sites)if(allowedSites.has(site.id)&&typeof site.name==='string')sites.set(site.id,{name:site.name,workers:new Set()});
 for(const r of workers.values())for(const site of r.worksiteIds)sites.get(site)?.workers.add(r.id);
 return {workers,sites};
}
export function shiftReminderTargets(a:ReturnType<typeof shiftReminderAudience>,mode:'sites'|'workers',selected:ReadonlySet<string>){
 if(!a)return [];
 return [...new Set([...selected].flatMap(id=>mode==='sites'?[...(a.sites.get(id)?.workers??[])]:a.workers.has(id)?[id]:[]))].sort();
}

import {useState,type ReactNode} from 'react';
import {useTranslation} from 'react-i18next';
import type {WorkerDirectoryGroup} from './factory-worker-directory';
import './factory-worker-directory.css';

const labels={
 ru:{agency:'Агентство',site:'Площадка',leader:'Руководитель',unassigned:'Без руководителя',unknown:'Не удалось определить',people:'Работники',manage:'Управлять назначениями',own:'Свои работники',assigned:'Текущие назначения',create:'Создание аккаунта',legacy:'Приглашения по ссылке',requests:'Заявки от агентств',open:'Открыть список работников',scope:'Учитываются работники с действующими назначениями.',manageOwn:'Управлять своими работниками',empty:'На выбранных площадках пока нет работников агентств.',previous:'Назад',next:'Далее'},
 uk:{agency:'Агенція',site:'Майданчик',leader:'Керівник',unassigned:'Без керівника',unknown:'Не вдалося визначити',people:'Працівники',manage:'Керувати призначеннями',own:'Власні працівники',assigned:'Поточні призначення',create:'Створення акаунта',legacy:'Запрошення за посиланням',requests:'Заявки від агенцій',open:'Відкрити список працівників',scope:'Враховано працівників із чинними призначеннями.',manageOwn:'Керувати власними працівниками',empty:'На вибраних майданчиках поки немає працівників агенцій.',previous:'Назад',next:'Далі'},
 pl:{agency:'Agencja',site:'Lokalizacja',leader:'Brygadzista',unassigned:'Bez brygadzisty',unknown:'Nie udało się ustalić',people:'Pracownicy',manage:'Zarządzaj przydziałami',own:'Właśni pracownicy',assigned:'Aktualne przydziały',create:'Tworzenie konta',legacy:'Zaproszenia przez link',requests:'Zgłoszenia od agencji',open:'Otwórz listę pracowników',scope:'Uwzględniono pracowników z aktywnym przydziałem.',manageOwn:'Zarządzaj własnymi pracownikami',empty:'Brak pracowników agencyjnych w wybranych lokalizacjach.',previous:'Wstecz',next:'Dalej'},
 en:{agency:'Agency',site:'Worksite',leader:'Foreman',unassigned:'No foreman assigned',unknown:'Could not determine',people:'Workers',manage:'Manage assignments',own:'Direct workers',assigned:'Current assignments',create:'Create an account',legacy:'Link invitations',requests:'Agency requests',open:'Open worker list',scope:'Only workers with active assignments are counted.',manageOwn:'Manage direct workers',empty:'There are no agency workers at the selected worksites.',previous:'Previous',next:'Next'},
};
export function factoryDirectoryCopy(locale:string){return labels[locale.split('-')[0] as keyof typeof labels]??labels.pl}
const limit=10;
export function FactoryWorkerDirectory({groups,workerName,siteName,leaderName,action}:{groups:WorkerDirectoryGroup[];workerName:(id:string)=>string;siteName:(id:string)=>string;leaderName:(id:string|undefined|null,site:string)=>string;action?:(row:WorkerDirectoryGroup['rows'][number])=>ReactNode}){
 const {i18n}=useTranslation(),c=factoryDirectoryCopy(i18n.language),[agency,A]=useState(''),[page,P]=useState(0);
 if(!groups.length)return <p>{c.empty}</p>;
 const scoped=groups.some(g=>g.id===agency)?groups.filter(g=>g.id===agency):groups;
 const entries=scoped.flatMap(g=>g.rows.map(row=>({group:g,row})));
 const totalPages=Math.ceil(entries.length/limit),current=Math.min(page,totalPages-1);
 return <div className="factory-worker-directory">
  <p className="muted-copy">{c.scope}</p>
  {groups.length>1&&<div className="factory-worker-directory__groups">
   <label className="field-label">{c.agency}<select value={scoped.length===groups.length?'':agency} onChange={e=>{A(e.target.value);P(0)}}><option value="">{c.people}: {groups.reduce((n,g)=>n+g.people,0)}</option>{groups.map(g=><option key={g.id} value={g.id}>{g.name} · {g.people}</option>)}</select></label>
  </div>}
  {scoped.map(g=>{const rows=entries.slice(current*limit,(current+1)*limit).filter(e=>e.group.id===g.id);return rows.length>0&&<section key={g.id} className="factory-worker-directory__group"><h3>{g.name} <span>{g.people}</span></h3><ul>{rows.map(({row})=><li key={row.worksiteId+':'+row.membershipId}>
   <div><strong>{workerName(row.membershipId)}</strong><dl><div><dt>{c.site}</dt><dd>{siteName(row.worksiteId)}</dd></div><div><dt>{c.leader}</dt><dd>{leaderName(row.leaderId,row.worksiteId)}</dd></div></dl></div>{action?.(row)}
  </li>)}</ul></section>})}
  {totalPages>1&&<div className="form-actions"><button type="button" className="button button--outline" disabled={!current} onClick={()=>P(current-1)}>{c.previous}</button><span aria-live="polite">{current+1} / {totalPages}</span><button type="button" className="button button--outline" disabled={current+1===totalPages} onClick={()=>P(current+1)}>{c.next}</button></div>}
 </div>
}

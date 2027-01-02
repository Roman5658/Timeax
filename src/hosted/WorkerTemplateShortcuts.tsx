import {Clock3, CornerDownLeft, Grip, Lock, LockOpen, Plus, Trash2, Zap} from 'lucide-react';
import {useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent} from 'react';
import {createPortal} from 'react-dom';
import {useTranslation} from 'react-i18next';
import type {QuickTemplate} from './WorkerQuickShift';
import {formatShortcutHours,migratePageShortcut,migrateViewportShortcut,moveShortcutBetweenBounds,shortcutOffset,shortcutPosition,type ShortcutPosition as Point} from './worker-template-position';
import '../styles/worker-template-shortcuts.css';

import {changed,teamCall,type ShiftTemplate as Template} from './team-workflow';
type Positions=Map<string,Point>;
type Drag={id:string;pointer:number;startX:number;startY:number;dx:number;dy:number;point?:Point};
const initial=(key:string,maxY=100000):Positions=>{
 try{
  const values:unknown=JSON.parse(localStorage.getItem(key)??'[]');
  if(!Array.isArray(values))return new Map();
  return new Map(values.filter((v):v is [string,Point]=>Array.isArray(v)&&typeof v[0]==='string'&&v[1]&&Number.isFinite(v[1].x)&&Number.isFinite(v[1].y))
   .map(([id,p])=>[id,{x:Math.min(1,Math.max(0,p.x)),y:Math.min(maxY,Math.max(0,p.y))}]));
 }catch{return new Map()}
};
const words={
 pl:{unlock:'Rozmieść szablony',lock:'Zakończ rozmieszczanie',hint:'Przeciągnij szablon za uchwyt. Klawiaturą: Enter przypina, strzałki przesuwają. Użyj ↩, aby odpiąć.',pin:'Przypnij skrót',move:'Przesuń skrót',restore:'Przywróć do szablonów'},
 ru:{unlock:'Расставить шаблоны',lock:'Закончить расстановку',hint:'Перетащите шаблон за ручку. С клавиатуры: Enter закрепляет, стрелки перемещают. Кнопка ↩ возвращает шаблон в блок.',pin:'Закрепить ярлык',move:'Передвинуть ярлык',restore:'Вернуть в шаблоны'},
 uk:{unlock:'Розмістити шаблони',lock:'Завершити розміщення',hint:'Перетягніть шаблон за ручку. З клавіатури: Enter закріплює, стрілки пересувають. Кнопка ↩ повертає шаблон до блоку.',pin:'Закріпити ярлик',move:'Пересунути ярлик',restore:'Повернути до шаблонів'},
 en:{unlock:'Arrange templates',lock:'Finish arranging',hint:'Drag a template by its handle. On a keyboard: Enter pins it, arrow keys move it. Use ↩ to return it to the list.',pin:'Pin shortcut',move:'Move shortcut',restore:'Return to templates'}
};
export function WorkerTemplateShortcuts({scope,organizationId,templates,canApply,loading,showEmpty,hideFloat,onApply,onAdd}:{
 scope:string;organizationId:string;templates:Template[];canApply:boolean;loading:boolean;showEmpty:boolean;hideFloat:boolean;
 onApply:(data:QuickTemplate)=>void;onAdd:()=>void;
}){
 const {t,i18n}=useTranslation();
 const lang=(i18n.resolvedLanguage??'en').split('-')[0];
 const copy=words[lang as keyof typeof words]??words.en;
 const key='timeax:worker-template-shortcuts:v4:'+scope;
 const [editing,setEditing]=useState(false),[placed,setPlaced]=useState(()=>initial(key));
 const [preview,setPreview]=useState<{id:string;point:Point}>();
 const [stage,setStage]=useState<HTMLElement|null>(null);
 const [,resize]=useState(0);
 const suppressClick=useRef(false),drag=useRef<Drag|undefined>(undefined),block=useRef<HTMLElement>(null);
 useLayoutEffect(()=>{
  const parent=block.current?.closest<HTMLElement>('[data-worker-shortcut-surface]');
  if(!parent)return;
  setStage(parent);
  try{
   if(localStorage.getItem(key)===null){
    const v3key='timeax:worker-template-shortcuts:v3:'+scope,v2key='timeax:worker-template-shortcuts:v2:'+scope;
    const hasV3=localStorage.getItem(v3key)!==null,hasV2=localStorage.getItem(v2key)!==null;
    const v3=initial(v3key),v2=initial(v2key),v1=initial('timeax:worker-template-shortcuts:v1:'+scope,1);
    const bounds=parent.getBoundingClientRect(),calendarBounds=block.current?.closest('[data-worker-shortcut-calendar]')?.getBoundingClientRect(),oldBounds=block.current?.closest('.portal-content')?.getBoundingClientRect();
    const next=hasV3&&calendarBounds?new Map([...v3].map(([id,point])=>[id,moveShortcutBetweenBounds(point,calendarBounds,bounds)])):
     hasV2&&oldBounds?new Map([...v2].map(([id,point])=>[id,migratePageShortcut(point,oldBounds,bounds)])):
     new Map([...v1].map(([id,point])=>[id,migrateViewportShortcut(point,bounds,window.innerWidth,window.innerHeight)]));
    if(hasV3||hasV2||next.size){setPlaced(next);localStorage.setItem(key,JSON.stringify([...next]));}
   }
  }catch{/* Preferences are optional. */}
  const update=()=>resize(n=>n+1), observer=new ResizeObserver(update);
  observer.observe(parent);window.addEventListener('resize',update);
  return()=>{observer.disconnect();window.removeEventListener('resize',update)};
 },[key,scope]);
 function put(id:string,point?:Point){
  const next=new Map(placed);
  if(point)next.set(id,point);else next.delete(id);
  setPlaced(next);
  try{localStorage.setItem(key,JSON.stringify([...next]));}catch{/* Preferences are optional. */}
 }
 function begin(e:PointerEvent<HTMLButtonElement>,id:string,fromBlock:boolean){
  if(!editing||!e.isPrimary||e.button!==0)return;
  suppressClick.current=false;
  const r=e.currentTarget.getBoundingClientRect();
  drag.current={id,pointer:e.pointerId,startX:e.clientX,startY:e.clientY,dx:fromBlock?22:e.clientX-r.left,dy:fromBlock?22:e.clientY-r.top};
  e.currentTarget.setPointerCapture(e.pointerId);
 }
 function move(e:PointerEvent<HTMLButtonElement>){
  const d=drag.current;
  if(!stage||!d||d.pointer!==e.pointerId||(!d.point&&Math.hypot(e.clientX-d.startX,e.clientY-d.startY)<6))return;
  d.point=shortcutPosition(stage.getBoundingClientRect(),e.clientX-d.dx,e.clientY-d.dy);setPreview({id:d.id,point:d.point});
 }
 function finish(e:PointerEvent<HTMLButtonElement>,commit:boolean){
  const d=drag.current;
  if(!d||d.pointer!==e.pointerId)return;
  if(d.point)suppressClick.current=true;
  if(commit&&d.point&&stage)put(d.id,shortcutPosition(stage.getBoundingClientRect(),e.clientX-d.dx,e.clientY-d.dy));
  drag.current=undefined;setPreview(undefined);
 }
 function arrows(e:KeyboardEvent<HTMLButtonElement>,id:string,p:Point){
  const delta:Record<string,[number,number]>={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};
  const dir=delta[e.key];if(!dir||!stage)return;
  e.preventDefault();const bounds=stage.getBoundingClientRect(),at=shortcutOffset(p,bounds),step=e.shiftKey?50:16;
  put(id,shortcutPosition(bounds,bounds.left+at.left+step*dir[0],bounds.top+at.top+step*dir[1]));
 }
 const handle=(id:string,fromBlock:boolean)=>({
  onPointerDown:(e:PointerEvent<HTMLButtonElement>)=>begin(e,id,fromBlock),onPointerMove:move,
  onPointerUp:(e:PointerEvent<HTMLButtonElement>)=>finish(e,true),
  onPointerCancel:(e:PointerEvent<HTMLButtonElement>)=>finish(e,false),
  onLostPointerCapture:(e:PointerEvent<HTMLButtonElement>)=>finish(e,false)
 });

 const [removed,setRemoved]=useState<ReadonlySet<string>>(()=>new Set());
 const [deleting,setDeleting]=useState<string>();
 const [deleteNotice,setDeleteNotice]=useState('');
 const pendingDelete=useRef(false);
 const operations=useRef(new Map<string,string>());
 const activeTemplates=templates.filter(v=>!removed.has(v.id));
 useLayoutEffect(()=>{
  if(![...placed.keys()].some(id=>removed.has(id)))return;
  const next=new Map([...placed].filter(([id])=>!removed.has(id)));
  setPlaced(next);
  try{localStorage.setItem(key,JSON.stringify([...next]));}catch{/* Preferences are optional. */}
 },[key,placed,removed]);
 async function remove(v:Template){
  if(pendingDelete.current||!window.confirm(t('team.deleteConfirm')))return;
  pendingDelete.current=true;setDeleting(v.id);setDeleteNotice('');
  const attempt=v.id+':'+v.revision;
  const operationId=operations.current.get(attempt)??crypto.randomUUID();
  operations.current.set(attempt,operationId);
  try{
   await teamCall(organizationId,'delete-template',{id:v.id,revision:v.revision,operationId});
   operations.current.delete(attempt);
   if(drag.current?.id===v.id){drag.current=undefined;setPreview(undefined);}
   setRemoved(previous=>new Set([...previous,v.id]));
   setDeleteNotice('workflow.messages.templateDeleted');
   changed();
  }catch(e){
   const code=e instanceof Error?e.message:'closed';
   setDeleteNotice('team.'+(['login','denied','conflict','invalid'].includes(code)?code:'closed'));
   if(code==='conflict'||code==='denied')changed();
  }finally{pendingDelete.current=false;setDeleting(undefined);}
 }
 const bounds=stage?.getBoundingClientRect();
 return <>
  <section className="dashboard-panel quick-template-panel" data-tour-section="templates" data-tour-element="templates-panel" ref={block}>
   <div className="panel-heading"><div><span className="eyebrow">{t('workflow.templates.eyebrow')}</span><h2>{t('workflow.templates.title')}</h2></div>
    <div className="worker-shortcuts__actions">
     {activeTemplates.length>0&&<button className="button button--outline button--small worker-shortcuts__edit" type="button" aria-label={editing?copy.lock:copy.unlock} aria-pressed={editing} title={editing?copy.lock:copy.unlock} onClick={()=>{drag.current=undefined;setPreview(undefined);setEditing(!editing)}}>{editing?<LockOpen size={17} aria-hidden="true"/>:<Lock size={17} aria-hidden="true"/>}<span>{editing?copy.lock:copy.unlock}</span></button>}
     <button className="icon-button" type="button" data-tour-action="templates" data-tour-element="templates-add" aria-label={t('workflow.templates.add')} onClick={onAdd}><Plus size={17} aria-hidden="true"/></button>
    </div>
   </div>
   {editing&&<p className="muted-copy">{copy.hint}</p>}
   {deleteNotice&&<p className="muted-copy" role={deleteNotice==='workflow.messages.templateDeleted'?'status':'alert'}>{t(deleteNotice)}</p>}
   <div className="quick-template-list">{activeTemplates.map(v=><div className="quick-template-card worker-shortcuts__row" key={v.id}>
    {placed.has(v.id)?<><div className="worker-shortcuts__placed"><span className="template-icon"><Clock3 size={17} aria-hidden="true"/></span><span className="template-main"><strong>{v.name}</strong><small>{v.data.startTime}-{v.data.endTime}</small></span></div><button type="button" className="icon-button" aria-label={copy.restore+': '+v.name} title={copy.restore} disabled={deleting===v.id} onClick={()=>put(v.id)}><CornerDownLeft size={16} aria-hidden="true"/></button></>:<button className={'template-apply'+(editing?' worker-shortcuts__handle':'')} type="button" disabled={!canApply&&!editing} aria-label={editing?copy.pin+': '+v.name:undefined} {...handle(v.id,true)} onClick={()=>{if(!editing){onApply(v.data);return}if(!suppressClick.current&&bounds){const row=block.current?.getBoundingClientRect();put(v.id,shortcutPosition(bounds,bounds.right-48,(row?.top??0)-54-Math.min(placed.size,3)*48))}suppressClick.current=false}}><span className="template-icon"><Zap size={17} aria-hidden="true"/></span><span className="template-main"><strong>{v.name}</strong><small>{v.data.startTime}-{v.data.endTime}</small></span><span className="template-go">{editing?<Grip size={18} aria-hidden="true"/>:t('workflow.templates.apply')}</span></button>}
    <button className="icon-button" type="button" aria-label={t('workflow.templates.delete')+': '+v.name} title={t('workflow.templates.delete')} disabled={!!deleting} onClick={()=>void remove(v)}><Trash2 size={17} aria-hidden="true"/></button>
   </div>)}{!activeTemplates.length&&!loading&&showEmpty&&<p className="muted-copy">{t('workflow.templates.empty')}</p>}</div>
  </section>
  {!hideFloat&&stage&&bounds&&createPortal(<div className="worker-shortcuts__overlay" data-shortcut-layout="page" style={{position:"absolute",inset:0}}>
   {activeTemplates.map(v=>{
    const p=(preview?.id===v.id?preview.point:undefined)??placed.get(v.id);
    if(!p)return null;
    const label=v.name+' · '+v.data.startTime+'–'+v.data.endTime;
    const ghost=!placed.has(v.id);
    return <div key={v.id} className={'worker-shortcuts__float'+(ghost?' worker-shortcuts__ghost':'')} style={shortcutOffset(p,bounds)}>
     {editing?<button type="button" tabIndex={ghost?-1:0} className="worker-shortcuts__handle" aria-label={copy.move+': '+label} title={label} {...handle(v.id,false)} onKeyDown={e=>arrows(e,v.id,p)}><Clock3 size={16} aria-hidden="true"/><small aria-hidden="true">{formatShortcutHours(v.data.startTime,v.data.endTime)}</small></button>:
      <button type="button" aria-label={label} title={label} disabled={!canApply} onClick={()=>onApply(v.data)}><Clock3 size={16} aria-hidden="true"/><small aria-hidden="true">{formatShortcutHours(v.data.startTime,v.data.endTime)}</small></button>}
     {editing&&!ghost&&<button type="button" className="worker-shortcuts__return" aria-label={copy.restore+': '+v.name} title={copy.restore} onClick={()=>put(v.id)}><CornerDownLeft size={14} aria-hidden="true"/></button>}
    </div>
   })}
  </div>,stage)}
 </>;
}

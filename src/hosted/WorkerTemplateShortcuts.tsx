import {Clock3, CornerDownLeft, Grip, Lock, LockOpen, Plus, Zap} from 'lucide-react';
import {useEffect, useRef, useState, type KeyboardEvent, type PointerEvent} from 'react';
import {createPortal} from 'react-dom';
import {useTranslation} from 'react-i18next';
import type {QuickTemplate} from './WorkerQuickShift';
import '../styles/worker-template-shortcuts.css';

type Template={id:string;name:string;data:QuickTemplate};
type Point={x:number;y:number};
type Positions=Map<string,Point>;
type Drag={id:string;pointer:number;startX:number;startY:number;dx:number;dy:number;fromBlock:boolean;point?:Point};
const clamp=(value:number)=>Math.min(1,Math.max(0,value));
const padding=10;
const size=()=>({w:Math.max(1,window.innerWidth-2*padding-70),h:Math.max(1,window.innerHeight-2*padding-46)});
const position=(x:number,y:number):Point=>{const {w,h}=size();return {x:clamp((x-padding)/w),y:clamp((y-padding)/h)}};
const initial=(key:string):Positions=>{
 try{
  const values:unknown=JSON.parse(localStorage.getItem(key)??'[]');
  if(!Array.isArray(values))return new Map();
  return new Map(values.filter((v):v is [string,Point]=>Array.isArray(v)&&typeof v[0]==='string'&&v[1]&&Number.isFinite(v[1].x)&&Number.isFinite(v[1].y))
   .map(([id,p])=>[id,{x:clamp(p.x),y:clamp(p.y)}]));
 }catch{return new Map()}
};
const words={
 pl:{unlock:'Rozmieść szablony',lock:'Zakończ rozmieszczanie',hint:'Przeciągnij szablon za uchwyt. Klawiaturą: Enter przypina, strzałki przesuwają. Użyj ↩, aby odpiąć.',pin:'Przypnij skrót',move:'Przesuń skrót',restore:'Przywróć do szablonów'},
 ru:{unlock:'Расставить шаблоны',lock:'Закончить расстановку',hint:'Перетащите шаблон за ручку. С клавиатуры: Enter закрепляет, стрелки перемещают. Кнопка ↩ возвращает шаблон в блок.',pin:'Закрепить ярлык',move:'Передвинуть ярлык',restore:'Вернуть в шаблоны'},
 uk:{unlock:'Розмістити шаблони',lock:'Завершити розміщення',hint:'Перетягніть шаблон за ручку. З клавіатури: Enter закріплює, стрілки пересувають. Кнопка ↩ повертає шаблон до блоку.',pin:'Закріпити ярлик',move:'Пересунути ярлик',restore:'Повернути до шаблонів'},
 en:{unlock:'Arrange templates',lock:'Finish arranging',hint:'Drag a template by its handle. On a keyboard: Enter pins it, arrow keys move it. Use ↩ to return it to the list.',pin:'Pin shortcut',move:'Move shortcut',restore:'Return to templates'}
};
export function WorkerTemplateShortcuts({scope,templates,canApply,loading,showEmpty,hideFloat,onApply,onAdd}:{
 scope:string;templates:Template[];canApply:boolean;loading:boolean;showEmpty:boolean;hideFloat:boolean;
 onApply:(data:QuickTemplate)=>void;onAdd:()=>void;
}){
 const {t,i18n}=useTranslation();
 const lang=(i18n.resolvedLanguage??'en').split('-')[0];
 const copy=words[lang as keyof typeof words]??words.en;
 const key='timeax:worker-template-shortcuts:v1:'+scope;
 const [editing,setEditing]=useState(false),[placed,setPlaced]=useState(()=>initial(key));
 const [preview,setPreview]=useState<{id:string;point:Point}>();
 const [,resize]=useState(0);
 const suppressClick=useRef(false),drag=useRef<Drag|undefined>(undefined),block=useRef<HTMLElement>(null);
 useEffect(()=>{
  const update=()=>resize(n=>n+1);
  window.addEventListener('resize',update);
  return()=>window.removeEventListener('resize',update);
 },[]);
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
  drag.current={id,pointer:e.pointerId,startX:e.clientX,startY:e.clientY,dx:fromBlock?22:e.clientX-r.left,dy:fromBlock?22:e.clientY-r.top,fromBlock};
  e.currentTarget.setPointerCapture(e.pointerId);
 }
 function move(e:PointerEvent<HTMLButtonElement>){
  const d=drag.current;
  if(!d||d.pointer!==e.pointerId||(!d.point&&Math.hypot(e.clientX-d.startX,e.clientY-d.startY)<6))return;
  d.point=position(e.clientX-d.dx,e.clientY-d.dy);setPreview({id:d.id,point:d.point});
 }
 function finish(e:PointerEvent<HTMLButtonElement>,commit:boolean){
  const d=drag.current;
  if(!d||d.pointer!==e.pointerId)return;
  if(d.point)suppressClick.current=true;
  if(commit&&d.point){
   const b=block.current?.getBoundingClientRect();
   const overBlock=b&&e.clientX>=b.left&&e.clientX<=b.right&&e.clientY>=b.top&&e.clientY<=b.bottom;
   if(!overBlock)put(d.id,position(e.clientX-d.dx,e.clientY-d.dy));
   else if(!d.fromBlock)put(d.id);
  }
  drag.current=undefined;setPreview(undefined);
 }
 function arrows(e:KeyboardEvent<HTMLButtonElement>,id:string,p:Point){
  const delta:Record<string,[number,number]>={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};
  const dir=delta[e.key];if(!dir)return;
  e.preventDefault();const {w,h}=size();const step=e.shiftKey?50:16;
  put(id,{x:clamp(p.x+step*dir[0]/w),y:clamp(p.y+step*dir[1]/h)});
 }
 const handle=(id:string,fromBlock:boolean)=>({
  onPointerDown:(e:PointerEvent<HTMLButtonElement>)=>begin(e,id,fromBlock),onPointerMove:move,
  onPointerUp:(e:PointerEvent<HTMLButtonElement>)=>finish(e,true),
  onPointerCancel:(e:PointerEvent<HTMLButtonElement>)=>finish(e,false),
  onLostPointerCapture:(e:PointerEvent<HTMLButtonElement>)=>finish(e,false)
 });
 const inline=templates.filter(v=>!placed.has(v.id));
 const {w,h}=size();
 return <>
  <section className="dashboard-panel quick-template-panel" ref={block}>
   <div className="panel-heading"><div><span className="eyebrow">{t('workflow.templates.eyebrow')}</span><h2>{t('workflow.templates.title')}</h2></div>
    <div className="worker-shortcuts__actions">
     {templates.length>0&&<button className="button button--outline button--small worker-shortcuts__edit" type="button" aria-label={editing?copy.lock:copy.unlock} aria-pressed={editing} title={editing?copy.lock:copy.unlock} onClick={()=>{drag.current=undefined;setPreview(undefined);setEditing(!editing)}}>{editing?<LockOpen size={17} aria-hidden="true"/>:<Lock size={17} aria-hidden="true"/>}<span>{editing?copy.lock:copy.unlock}</span></button>}
     <button className="icon-button" type="button" aria-label={t('workflow.templates.add')} onClick={onAdd}><Plus size={17} aria-hidden="true"/></button>
    </div>
   </div>
   {editing&&<p className="muted-copy">{copy.hint}</p>}
   <div className="quick-template-list">{inline.map(v=><div className="quick-template-card worker-shortcuts__row" key={v.id}>
    <button className={'template-apply'+(editing?' worker-shortcuts__handle':'')} type="button" disabled={!canApply&&!editing} aria-label={editing?copy.pin+': '+v.name:undefined} {...handle(v.id,true)} onClick={()=>{if(!editing){onApply(v.data);return}if(!suppressClick.current)put(v.id,{x:1,y:clamp(.65+placed.size*.09)});suppressClick.current=false}}><span className="template-icon"><Zap size={17} aria-hidden="true"/></span><span className="template-main"><strong>{v.name}</strong><small>{v.data.startTime}-{v.data.endTime}</small></span><span className="template-go">{editing?<Grip size={18} aria-hidden="true"/>:t('workflow.templates.apply')}</span></button>
   </div>)}{!templates.length&&!loading&&showEmpty&&<p className="muted-copy">{t('workflow.templates.empty')}</p>}</div>
  </section>
  {!hideFloat&&createPortal(<div className="worker-shortcuts__overlay">
   {templates.map(v=>{
    const p=(preview?.id===v.id?preview.point:undefined)??placed.get(v.id);
    if(!p)return null;
    const label=v.name+' · '+v.data.startTime+'–'+v.data.endTime;
    const ghost=!placed.has(v.id);
    return <div key={v.id} className={'worker-shortcuts__float'+(ghost?' worker-shortcuts__ghost':'')} style={{left:padding+p.x*w,top:padding+p.y*h}}>
     {editing?<button type="button" tabIndex={ghost?-1:0} className="worker-shortcuts__handle" aria-label={copy.move+': '+label} title={label} {...handle(v.id,false)} onKeyDown={e=>arrows(e,v.id,p)}><Clock3 size={16} aria-hidden="true"/><small aria-hidden="true">{v.data.startTime}</small></button>:
      <button type="button" aria-label={label} title={label} disabled={!canApply} onClick={()=>onApply(v.data)}><Clock3 size={16} aria-hidden="true"/><small aria-hidden="true">{v.data.startTime}</small></button>}
     {editing&&!ghost&&<button type="button" className="worker-shortcuts__return" aria-label={copy.restore+': '+v.name} title={copy.restore} onClick={()=>put(v.id)}><CornerDownLeft size={14} aria-hidden="true"/></button>}
    </div>
   })}
  </div>,document.body)}
 </>;
}

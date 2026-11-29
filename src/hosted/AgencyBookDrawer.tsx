import { useEffect, useId, useRef, useState, type ReactNode,type CSSProperties } from 'react';
import './agency-workers.css';

/** Native modal dialog with book motion, keyboard dismissal, and return focus. */
export function AgencyBookDrawer({title,closeLabel,busy=false,centered=false,onClose,children,placement,className,id}:{
 title:string;closeLabel:string;busy?:boolean;centered?:boolean;onClose:()=>void;children:ReactNode;className?:string;id?:string;placement?:{left:number;top:number;width:number;side:'left'|'right'}
}){
 const ref=useRef<HTMLDialogElement>(null),titleId=useId(),timer=useRef<number>(0),opener=useRef<HTMLElement|null>(null);
 const [closing,setClosing]=useState(false);
 const dismiss=()=>{
  if(busy||closing)return;
  if(window.matchMedia('(prefers-reduced-motion:reduce)').matches){onClose();return}
  setClosing(true);
  timer.current=window.setTimeout(onClose,280);
 };
 useEffect(()=>{
  const el=ref.current;
  opener.current=document.activeElement instanceof HTMLElement?document.activeElement:null;
  if(el&&!el.open)el.showModal();
  return()=>{window.clearTimeout(timer.current);if(el?.open)el.close();opener.current?.focus({preventScroll:true})};
 },[]);
 return <dialog ref={ref} id={id} className={'agency-book'+(centered?' agency-book--center':'')+(closing?' agency-book--closing':'')+(placement?' agency-book--adjacent agency-book--adjacent-'+placement.side:'')+(className?' '+className:'')}
  style={placement?{'--book-left':placement.left+'px','--book-top':placement.top+'px','--book-width':placement.width+'px'} as CSSProperties:undefined}
  aria-labelledby={titleId} onCancel={e=>{if(e.target!==e.currentTarget)return;e.preventDefault();dismiss()}}
  onClick={e=>{if(e.target===e.currentTarget){const rect=e.currentTarget.getBoundingClientRect();if(e.clientX<rect.left||e.clientX>rect.right||e.clientY<rect.top||e.clientY>rect.bottom)dismiss()}}}>
  <header><h2 id={titleId}>{title}</h2><button type="button" className="button button--outline" disabled={busy||closing} onClick={dismiss} aria-label={closeLabel} autoFocus>×</button></header>
  <div className="agency-book__body" inert={closing}>{children}</div>
 </dialog>;
}


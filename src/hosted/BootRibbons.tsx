import {useId,useLayoutEffect,useRef} from "react";
import geometry from "./boot-ribbon-paths.json";
import {ribbonTween} from "./boot-ribbon-tween";

const PERIOD=4000;
const TAU=2*Math.PI;
const palettes=[
 [["#1d4cbd","#4d9dff","#4d9dff"],["#4d9dff","#bde8ff","#4d9dff"],["#4d9dff","#bde8ff","#bde8ff"]],
 [["#08776b","#25ebac","#25ebac"],["#25ebac","#c3ffed","#25ebac"],["#25ebac","#c3ffed","#c3ffed"]],
];
const stops=[[0,.44,1],[0,.74,1],[0,.65,1]];
const opacity=[[.16,.29,.49],[.26,.68,.42],[0,.24,.47]];
function pathString(xs:number[],ys:ArrayLike<number>,split:number,format:(v:number)=>string){
 const point=(k:number)=>xs[k]+" "+format(ys[k]);
 let d="M"+point(0);
 for(let k=1;k<split;k+=3)d+="C"+point(k)+" "+point(k+1)+" "+point(k+2);
 d+="L"+point(split);
 for(let k=split+1;k<xs.length;k+=3)d+="C"+point(k)+" "+point(k+1)+" "+point(k+2);
 return d+"Z";
}
const atRest=geometry.ribbons.map(({xs,ys,split})=>pathString(xs,ys[0],split,String));
const smooth=(v:number)=>v.toFixed(2);

export function BootRibbons(){
 const ref=useRef<SVGSVGElement>(null),prefix=useId();
 const color=(i:number,j:number)=>prefix+"-ribbon-"+i+"-"+j;
 useLayoutEffect(()=>{
  const svg=ref.current,root=svg?.parentElement;
  if(!svg||!root)return;
  const paths=svg.querySelectorAll("path"),dots=svg.querySelectorAll("g[data-dots]");
  const motion=window.matchMedia("(prefers-reduced-motion: reduce)");
  const buffers=geometry.ribbons.map(({xs})=>new Float32Array(xs.length));
  let frame=0,epoch:number|undefined;
  function paint(time:number){
   geometry.ribbons.forEach(({xs,ys,split},r)=>{
    const phase=(time%PERIOD)*ys.length/PERIOD,i=Math.floor(phase),t=phase-i,n=ys.length;
    const a=ys[(i+n-1)%n],b=ys[i],c=ys[(i+1)%n],d=ys[(i+2)%n],y=buffers[r];
    for(let k=0;k<xs.length;k++)y[k]=ribbonTween(a[k],b[k],c[k],d[k],t);
    paths[r].setAttribute("d",pathString(xs,y,split,smooth));
   });
   dots.forEach((g,i)=>{
    const travel=.5-.5*Math.cos(TAU*(time+i*2200)/6000);
    g.setAttribute("transform","translate("+smooth(-5+14*travel)+" "+smooth(8-19*travel)+")");
    g.setAttribute("opacity",smooth(.36+.48*travel));
   });
  }
  function tick(now:number){
   frame=0;
   if(document.hidden||motion.matches)return;
   epoch??=now;
   paint(now-epoch);
   frame=requestAnimationFrame(tick);
  }
  function sync(){
   if(frame){cancelAnimationFrame(frame);frame=0;}
   if(motion.matches||document.hidden)return;
   frame=requestAnimationFrame(tick);
  }
  root.dataset.ribbonsReady="true";
  document.addEventListener("visibilitychange",sync);
  motion.addEventListener("change",sync);
  sync();
  return()=>{
   if(frame)cancelAnimationFrame(frame);
   document.removeEventListener("visibilitychange",sync);
   motion.removeEventListener("change",sync);
   delete root.dataset.ribbonsReady;
  };
 },[]);
 return <svg ref={ref} className="boot-ribbon-surface" viewBox="0 0 720 1280" preserveAspectRatio="none" aria-hidden="true">
  <defs>{palettes.map((palette,i)=>palette.map((colors,j)=><linearGradient key={color(i,j)} id={color(i,j)} gradientUnits="userSpaceOnUse" x1={0} x2={720}>
   {colors.map((c,k)=><stop key={k} offset={stops[j][k]} stopColor={c} stopOpacity={opacity[j][k]}/>)}
  </linearGradient>))}</defs>
  {atRest.map((d,r)=>{
   const i=Math.floor(r/2)%2,body=r%2===0;
   return <path key={r} d={d} fill={"url(#"+color(i,body?0:2)+")"} stroke={body?"url(#"+color(i,1)+")":undefined} strokeWidth={body?1.25:undefined} strokeLinejoin="round" strokeLinecap="round"/>;
  })}
  {geometry.dots.map((dots,i)=><g key={i} data-dots={i} opacity={.45} fill={i?"#68fbd0":"#70ddff"}>
   {dots.map(([x,y,r],j)=><circle key={j} cx={x} cy={y} r={r}/>)}
  </g>)}
 </svg>;
}

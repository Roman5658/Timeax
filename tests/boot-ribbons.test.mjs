import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {ribbonTween} from "../src/hosted/boot-ribbon-tween.ts";

test("ribbons retain their gradient geometry and move continuously at every join, including the loop boundary",async()=>{
 const data=JSON.parse(await readFile(new URL("../src/hosted/boot-ribbon-paths.json",import.meta.url),"utf8"));
 assert.equal(data.ribbons.length,8);
 assert.equal(data.dots.length,2);
 for(const {xs,ys,split} of data.ribbons){
  assert.equal(ys.length,16);
  assert.equal((split-1)%3,0);
  assert.equal((xs.length-split-1)%3,0);
  for(let i=0;i<ys.length;i++){
   const n=ys.length,a=ys[(i+n-1)%n],b=ys[i],c=ys[(i+1)%n],d=ys[(i+2)%n],e=ys[(i+3)%n];
   for(let k=0;k<xs.length;k++){
    const from=t=>ribbonTween(a[k],b[k],c[k],d[k],t);
    const to=t=>ribbonTween(b[k],c[k],d[k],e[k],t);
    assert.ok(Math.abs(from(1)-to(0))<1e-8);
    const h=1e-6;
    assert.ok(Math.abs((from(1)-from(1-h))/h-(to(h)-to(0))/h)<.002);
   }
  }
 }
});
test("no animation runs in the pre-JavaScript SVG fallback",async()=>{
 const svg=await readFile(new URL("../src/hosted/boot-ribbons.svg",import.meta.url),"utf8");
 assert.equal((svg.match(/<path /g)??[]).length,8);
 assert.doesNotMatch(svg,/<animate|@keyframes/);
});

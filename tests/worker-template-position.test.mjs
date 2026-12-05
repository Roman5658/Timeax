import assert from 'node:assert/strict';
import test from 'node:test';
import {shortcutPosition,shortcutOffset,migrateViewportShortcut,migratePageShortcut,formatShortcutHours} from '../src/hosted/worker-template-position.ts';

const workspace={left:0,top:-600,width:390,height:1900};
test('drop and reload preserve the page location through scrolling',()=>{
 const position=shortcutPosition(workspace,200,180);
 const {left,top}=shortcutOffset(position,workspace);
 assert.equal(left,200);
 assert.equal(top+workspace.top,180);
 const moved={...workspace,top:-820};
 assert.deepEqual(shortcutOffset(position,moved),{left,top});
 assert.equal(shortcutOffset(position,moved).top+moved.top,-40);
 assert.deepEqual(shortcutPosition(moved,200,-40),position);
});
test('resize keeps the shortcut in bounds without rescaling its vertical offset',()=>{
 const position=shortcutPosition(workspace,650,300);
 assert.equal(position.x,1);
 assert.deepEqual(shortcutOffset(position,{...workspace,width:320,height:1700}),{left:221,top:900});
});
test('old viewport placement is retained on migration at the current scroll offset',()=>{
 const p=migrateViewportShortcut({x:.5,y:.5},workspace,390,800);
 const at=shortcutOffset(p,workspace);
 assert.ok(Math.abs(at.left-160)<.001);
 assert.equal(at.top+workspace.top,377);
});

test("shortcut labels include both times, retaining nonzero minutes",()=>{
 assert.equal(formatShortcutHours("06:00","14:00"),"6/14");
 assert.equal(formatShortcutHours("06:30","14:15"),"6:30/14:15");
 assert.equal(formatShortcutHours("22:00","06:00"),"22/6");
});
test("moving the anchor to the calendar preserves an existing drop",()=>{
 const p=migratePageShortcut({x:.5,y:880},workspace,{...workspace,left:14,top:-530,width:362});
 const at=shortcutOffset(p,{...workspace,left:14,top:-530,width:362});
 assert.equal(at.left+14,160);assert.equal(at.top-530,290);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import {shortcutPosition,shortcutOffset,migrateViewportShortcut} from '../src/hosted/worker-template-position.ts';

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
 assert.deepEqual(shortcutOffset(position,{...workspace,width:320,height:1700}),{left:240,top:900});
});
test('old viewport placement is retained on migration at the current scroll offset',()=>{
 const p=migrateViewportShortcut({x:.5,y:.5},workspace,390,800);
 const at=shortcutOffset(p,workspace);
 assert.equal(at.left,160);
 assert.equal(at.top+workspace.top,377);
});

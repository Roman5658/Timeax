export type ShortcutPosition={x:number;y:number};
export type ShortcutBounds={left:number;top:number;width:number;height:number};
const padding=10;
const clamp=(value:number,max:number)=>Math.min(max,Math.max(0,value));
const length=(value:number,reserved:number)=>Math.max(1,value-2*padding-reserved);

export function shortcutPosition(bounds:ShortcutBounds,left:number,top:number):ShortcutPosition{
 return {x:clamp((left-bounds.left-padding)/length(bounds.width,70),1),y:clamp(top-bounds.top-padding,length(bounds.height,46))};
}
export function shortcutOffset(position:ShortcutPosition,bounds:ShortcutBounds){
 return {left:padding+clamp(position.x,1)*length(bounds.width,70),top:padding+clamp(position.y,length(bounds.height,46))};
}
export function migrateViewportShortcut(position:ShortcutPosition,bounds:ShortcutBounds,viewportWidth:number,viewportHeight:number){
 return shortcutPosition(bounds,padding+position.x*length(viewportWidth,70),padding+position.y*length(viewportHeight,46));
}

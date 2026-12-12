// Some browsers report focus and visibility for the same return to a tab.
// Start the first read immediately; only ignore near-duplicate automatic
// signals. Actions completed by the user bypass this guard.
export function createPassiveWake(load:()=>void,canStart:()=>boolean,now=()=>performance.now()){
 let last=-Infinity;
 return ()=>{
  const at=now();
  if(at-last<350||!canStart())return;
  last=at;
  load();
 };
}

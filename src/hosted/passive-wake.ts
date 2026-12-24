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

// Keep existing 30-second fallback while a person is using the cabinet.
// An unattended visible screen needs only one read per minute; focus,
// connection recovery, and returning user activity still trigger immediately.
export function createCabinetPoll(load:()=>void,canStart:()=>boolean,now=()=>performance.now()){
 let lastRead=-Infinity,lastInteraction=now();
 const wake=createPassiveWake(()=>{lastRead=now();load()},canStart,now);
 return {
  wake,
  tick(){if(now()-lastInteraction<300_000||now()-lastRead>=60_000)wake()},
  interact(){const idle=now()-lastInteraction>=300_000;lastInteraction=now();if(idle)wake()}
 };
}

// Startup windows are offsets, not a gate. Security checks and the selected
// screen run immediately; only passive header reads use these timers.
export const CABINET_PASSIVE_WAVES = [300, 800, 1400] as const;
type Wave = 1 | 2 | 3;
type Schedule<T> = (dispatch: () => void, delay: number) => T;
export function scheduleCabinetPassiveWaves<T>(advance: (wave: Wave) => void, schedule: Schedule<T>, cancel: (token: T) => void){
 let live = true;
 const timers = CABINET_PASSIVE_WAVES.map((delay,index) => schedule(() => {
  if(live)advance((index+1) as Wave);
 },delay));
 return () => {live=false;timers.forEach(cancel);};
}

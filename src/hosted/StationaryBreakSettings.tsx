import {stationaryBreakWords} from './stationary-break-words';
import {useEffect,useState} from 'react';
import {StationaryCardJournal} from './StationaryCardJournal';
export type CardBreakConfig={mode:'legacy'|'track-paid'|'deduct-unpaid';revision:number};
export const isCardBreakConfig=(v:unknown):v is CardBreakConfig=>{
 const c=v as CardBreakConfig;
 return !!c&&['legacy','track-paid','deduct-unpaid'].includes(c.mode)&&Number.isSafeInteger(c.revision)&&c.revision>=0;
};
export function StationaryBreakSettings({config,language,busy,cardId,save,read}:{config:CardBreakConfig;language:string;busy:boolean;cardId:string;
 save:(mode:CardBreakConfig['mode'],revision:number)=>void;read:(day:string,signal:AbortSignal,cursor?:string)=>Promise<unknown>}){
 const w=stationaryBreakWords(language);
 const [mode,M]=useState(config.mode);
 useEffect(()=>M(config.mode),[config.mode,config.revision]);
 return <div className="notice-box">
  <label className="field-label">{w[0]}<select value={mode} disabled={busy} onChange={e=>M(e.target.value as CardBreakConfig['mode'])}>
   <option value="legacy">{w[1]}</option><option value="track-paid">{w[2]}</option><option value="deduct-unpaid">{w[3]}</option>
  </select></label>
  <button type="button" className="button button--outline button--small" disabled={busy||config.mode===mode} onClick={()=>save(mode,config.revision)}>{w[4]}</button>
  <p>{w[5]}</p>
  <details><summary>{w[6]}</summary><StationaryCardJournal key={cardId} cardId={cardId} language={language} read={read}/></details>
 </div>;
}

import {shiftDayCopy,type ShiftDayMark} from './shift-day-marks';
import '../styles/shift-day-mark.css';

export function ShiftDayBadge({mark,language,site}:{mark?:ShiftDayMark;language?:string;site?:string}){
 if(!mark)return null;
 const copy=shiftDayCopy(language);
 return <span className="shift-day-mark" data-tone={(mark.index-1)%4}>
  <span className="shift-day-mark__number">{copy.shift} {mark.index}/{mark.total}</span>
  {site&&<span className="shift-day-mark__site">{site}</span>}
  <span className="shift-day-mark__label" data-review={mark.kind!=='check'||undefined}>{copy[mark.kind]}</span>
 </span>;
}

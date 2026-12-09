type ShiftTime={localDate:string;startTime:string;endTime:string;startAt?:string;endAt?:string};
export type ShiftDayMark={index:number;total:number;kind:'check'|'overlap'|'duplicate'};
export function shiftDayMarks<T extends {id:string;data:ShiftTime}>(rows:readonly T[],person:(row:T)=>string,key:(row:T)=>string=row=>row.id){
 const groups=new Map<string,T[]>(), marks=new Map<string,ShiftDayMark>();
 for(const row of rows){
  const k=JSON.stringify([person(row),row.data.localDate]),group=groups.get(k);
  if(group)group.push(row);else groups.set(k,[row]);
 }
 const minute=(n:string)=>Number(n.slice(0,2))*60+Number(n.slice(3,5));
 const interval=(row:T)=>{
  const d=row.data,start=Date.parse(d.startAt??''),end=Date.parse(d.endAt??'');
  return Number.isFinite(start)&&Number.isFinite(end)&&end>start?[start,end]:undefined;
 };
 for(const group of groups.values()){
  if(group.length<2)continue;
  group.sort((a,b)=>a.data.startTime.localeCompare(b.data.startTime)||a.data.endTime.localeCompare(b.data.endTime)||key(a).localeCompare(key(b)));
  const intervals=group.map(interval);
  const kinds:ShiftDayMark['kind'][]=group.map(()=> 'check');
  for(let i=0;i<group.length;i++)for(let j=i+1;j<group.length;j++){
   const a=group[i].data,b=group[j].data,x=intervals[i],y=intervals[j];
   let same=false,overlap=false;
   if(x&&y){
    same=x[0]===y[0]&&x[1]===y[1];overlap=x[0]<y[1]&&y[0]<x[1];
   }else{
    const s=minute(a.startTime),t=minute(b.startTime),e=minute(a.endTime),f=minute(b.endTime);
    same=a.startTime===b.startTime&&a.endTime===b.endTime;
    overlap=s<(f<t?f+1440:f)&&t<(e<s?e+1440:e);
   }
   for(const n of [i,j])if(same)kinds[n]='duplicate';else if(overlap&&kinds[n]==='check')kinds[n]='overlap';
  }
  group.forEach((row,i)=>marks.set(key(row),{index:i+1,total:group.length,kind:kinds[i]}));
 }
 return marks;
}

const labels={
 pl:{shift:'Zmiana',check:'Sprawdź: kilka zmian jednego dnia',overlap:'Sprawdź: godziny zmian się pokrywają',duplicate:'Możliwy duplikat: identyczne godziny'},
 en:{shift:'Shift',check:'Check: several shifts on one day',overlap:'Check: shifts overlap',duplicate:'Possible duplicate: identical hours'},
 ru:{shift:'Смена',check:'Проверьте: несколько смен за день',overlap:'Проверьте: время смен пересекается',duplicate:'Возможный дубль: одинаковое время'},
 uk:{shift:'Зміна',check:'Перевірте: кілька змін за день',overlap:'Перевірте: час змін перетинається',duplicate:'Можливий дубль: однаковий час'},
} as const;
export function shiftDayCopy(language?:string){return labels[language?.split('-')[0] as keyof typeof labels]??labels.pl;}

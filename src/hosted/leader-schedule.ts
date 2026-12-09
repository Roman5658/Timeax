import {cleanTeamDay} from './team-communication.ts';
export const leaderScheduleWeekdays=[1,2,3,4,5,6,0] as const;
export function leaderScheduleDates(from:string,to:string,weekdays:readonly number[]){
 if(!cleanTeamDay(from)||!cleanTeamDay(to))return [];
 const first=Date.parse(from+'T00:00:00Z'),last=Date.parse(to+'T00:00:00Z'),n=(last-first)/86_400_000;
 if(n<0||n>30)return [];
 const dates:string[]=[];
 for(let i=0;i<=n;i++){
  const date=new Date(first+i*86_400_000);
  if(weekdays.includes(date.getUTCDay()))dates.push(date.toISOString().slice(0,10));
 }
 return dates;
}
export const leaderScheduleDays=(from:string,to:string,weekdays:readonly number[])=>leaderScheduleDates(from,to,weekdays).length;
const words={
 pl:{weekdays:'Dni tygodnia',hint:'Wybierz zakres do 31 dni i wpisz godziny tylko raz.',days:(n:number)=>'Dni w grafiku: '+n+'.',empty:'Najpierw przyjmij pracownika do swojej drużyny w tej lokalizacji.'},
 ru:{weekdays:'Дни недели',hint:'Выбери период до 31 дня и укажи время один раз.',days:(n:number)=>'Дней в графике: '+n+'.',empty:'Сначала прими работника в свою команду на этой площадке.'},
 uk:{weekdays:'Дні тижня',hint:'Вибери період до 31 дня й укажи години один раз.',days:(n:number)=>'Днів у графіку: '+n+'.',empty:'Спочатку прийми працівника до своєї команди на цьому майданчику.'},
 en:{weekdays:'Days of the week',hint:'Choose up to 31 days and enter the shift times once.',days:(n:number)=>'Scheduled days: '+n+'.',empty:'Accept a worker into your team at this worksite first.'},
} as const;
export const leaderScheduleCopy=(language:string)=>words[language?.split('-')[0] as keyof typeof words]??words.en;

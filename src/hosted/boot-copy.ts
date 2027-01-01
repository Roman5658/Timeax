// Built-in first-screen copy. The splash and the resume banner must render
// before (and independently of) the full i18n dictionary chunk, so these
// strings live in code instead of locale files. Keep them short and in sync
// across languages; cabinet screens keep using the dictionary as before.
export type BootLanguage="pl"|"en"|"ru"|"uk";
export const bootLanguage=(value?:string|null):BootLanguage=>{
 const code=value?.toLowerCase().split("-")[0];
 return code==="en"||code==="ru"||code==="uk"?code:"pl";
};

/** Show the wake-up explanation only once loading is clearly not instant. */
export const wakeHintAfterSeconds=4;

const wakeCopy:Record<BootLanguage,string>={
 pl:"Serwer budzi się po przerwie — może to potrwać do minuty. Nie zamykaj strony.",
 en:"The server is waking up after a pause — this can take up to a minute. Please keep this page open.",
 ru:"Сервер просыпается после паузы — это может занять до минуты. Не закрывайте страницу.",
 uk:"Сервер прокидається після паузи — це може зайняти до хвилини. Не закривайте сторінку.",
};
export const bootWakeCopy=(lang:string)=>wakeCopy[bootLanguage(lang)];

const secondsUnit:Record<BootLanguage,string>={pl:"s",en:"s",ru:"с",uk:"с"};
/** Elapsed wait as the primary splash number: "7 s", then "1:05". */
export function formatBootElapsed(totalSeconds:number,lang:string){
 const seconds=Math.max(0,Math.floor(totalSeconds));
 if(seconds<60)return `${seconds} ${secondsUnit[bootLanguage(lang)]}`;
 return `${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,"0")}`;
}

const resumeCopy:Record<BootLanguage,{signedIn:string;open:string;close:string}>={
 pl:{signedIn:"Jesteś już zalogowany",open:"Otwórz panel",close:"Zamknij"},
 en:{signedIn:"You're already signed in",open:"Open workspace",close:"Close"},
 ru:{signedIn:"Вы уже вошли",open:"Открыть кабинет",close:"Закрыть"},
 uk:{signedIn:"Ви вже увійшли",open:"Відкрити кабінет",close:"Закрити"},
};
export const resumeBannerCopy=(lang:string)=>resumeCopy[bootLanguage(lang)];

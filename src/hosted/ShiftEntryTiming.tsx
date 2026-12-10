const entryTimingCopy={
 ru:{backdated:'Записано задним числом',advance:'Записано заранее'},
 pl:{backdated:'Wpis z datą wsteczną',advance:'Wpis z wyprzedzeniem'},
 uk:{backdated:'Записано заднім числом',advance:'Записано заздалегідь'},
 en:{backdated:'Backdated entry',advance:'Entered in advance'},
} as const;
export function ShiftEntryTiming({value,language}:{value:unknown;language:string}){
 if(value!=='backdated'&&value!=='advance')return null;
 const copy=entryTimingCopy[language.split('-')[0] as keyof typeof entryTimingCopy]??entryTimingCopy.en;
 return <small className="muted-copy">{copy[value]}</small>;
}

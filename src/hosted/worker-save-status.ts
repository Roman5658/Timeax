const messages={
 ru:{recorded:'Смена записана',estimate:'Окончание пока ориентировочное. Если ушёл в другое время, можешь поправить запись.',hours:'Записанные часы',estimated:'С ориентировочным концом',confirmed:'Зачтено'},
 pl:{recorded:'Zmiana zapisana',estimate:'Godzina zakończenia jest orientacyjna. Możesz ją poprawić, jeśli zakończysz pracę o innej porze.',hours:'Zapisane godziny',estimated:'Z przewidywanym zakończeniem',confirmed:'Zatwierdzono'},
 uk:{recorded:'Зміну записано',estimate:'Час закінчення поки орієнтовний. Можна виправити запис, якщо закінчиш роботу в інший час.',hours:'Записані години',estimated:'З орієнтовним завершенням',confirmed:'Зараховано'},
 en:{recorded:'Shift recorded',estimate:'The end time is an estimate. You can edit it if you finish at a different time.',hours:'Recorded hours',estimated:'With an estimated end',confirmed:'Confirmed'},
} as const;
export const workerSaveStatus=(language:string|undefined)=>messages[(language??'en').split('-')[0] as keyof typeof messages]??messages.en;

const messages={
 ru:{recorded:'Смена записана',estimate:'Окончание пока ориентировочное. Если ушёл в другое время, можешь поправить запись.',unsettled:'Записано, пока не в итогах'},
 pl:{recorded:'Zmiana zapisana',estimate:'Godzina zakończenia jest orientacyjna. Możesz ją poprawić, jeśli zakończysz pracę o innej porze.',unsettled:'Zapisane, jeszcze poza podsumowaniem'},
 uk:{recorded:'Зміну записано',estimate:'Час закінчення поки орієнтовний. Можна виправити запис, якщо закінчиш роботу в інший час.',unsettled:'Записано, поки не в підсумку'},
 en:{recorded:'Shift recorded',estimate:'The end time is an estimate. You can edit it if you finish at a different time.',unsettled:'Recorded, not yet in totals'},
} as const;
export const workerSaveStatus=(language:string|undefined)=>messages[(language??'en').split('-')[0] as keyof typeof messages]??messages.en;

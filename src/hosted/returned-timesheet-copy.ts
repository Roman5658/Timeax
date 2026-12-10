export function returnedTimesheetCopy(language:string){
 return ({ru:{pending:'Табели на перепроверку',check:'Перепроверить часы',returned:'Возвращён агентством'},
 pl:{pending:'Ewidencje do ponownej weryfikacji',check:'Sprawdź godziny ponownie',returned:'Zwrócono przez agencję'},
 uk:{pending:'Табелі на повторну перевірку',check:'Перевірити години',returned:'Повернуто агенцією'},
 en:{pending:'Timesheets to review again',check:'Review hours',returned:'Returned by agency'}} as const)[language.split('-')[0] as 'pl'|'ru'|'uk'|'en']??{pending:'Timesheets to review again',check:'Review hours',returned:'Returned by agency'};
}

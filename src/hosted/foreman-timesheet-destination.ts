export type ForemanTimesheetDestination='own'|'agency';
export function foremanTimesheetDestination(ownForeman:boolean, canSendOwn:boolean, requested:string|null):ForemanTimesheetDestination{
 // Links cannot grant another worker scope. The server independently checks every read and send.
 const allowed=ownForeman?'own':'agency';
 return !ownForeman&&canSendOwn&&requested==='own'?'own':allowed;
}
const copy={
 ru:{title:'Кому отправить табель',own:'Свои работники производства',agency:'Работники подключённых агентств',ownHint:'Табель получит производство. Оно подтвердит часы и оформит расчётные листки.',agencyHint:'Табель получит выбранное агентство.',restricted:'Доступный раздел зависит от того, каких работников ведёт руководитель.'},
 pl:{title:'Dokąd wysłać ewidencję',own:'Właśni pracownicy zakładu',agency:'Pracownicy połączonych agencji',ownHint:'Ewidencja trafi do zakładu, który zatwierdzi godziny i przygotuje rozliczenia.',agencyHint:'Ewidencja trafi do wybranej agencji.',restricted:'Dostęp zależy od tego, którymi pracownikami zarządza kierownik.'},
 uk:{title:'Куди надіслати табель',own:'Власні працівники виробництва',agency:'Працівники підключених агенцій',ownHint:'Виробництво отримає табель, підтвердить години й оформить розрахункові листки.',agencyHint:'Табель отримає вибрана агенція.',restricted:'Доступ залежить від того, якими працівниками керує керівник.'},
 en:{title:'Send timesheet to',own:'Direct factory staff',agency:'Connected agency workers',ownHint:'The factory receives the timesheet, confirms hours and prepares payslips.',agencyHint:'The selected agency receives the timesheet.',restricted:'The available section depends on the workers this foreman manages.'}
};
export function foremanTimesheetCopy(language:string|undefined){
 return copy[(language??'pl').split('-')[0] as keyof typeof copy]??copy.en;
}

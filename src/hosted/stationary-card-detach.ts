type DetachFallback=null|'manual'|'leader';

export function stationaryDetachFallback(mode:string|null,cardCount:number,connected:boolean,selected:Exclude<DetachFallback,null>):DetachFallback{
 if(mode!=='nfc_stationary'||cardCount!==1)return null;
 return connected?'manual':selected;
}

export const stationaryDetachCopy={
 ru:{open:'Отвязать карту',confirm:'Отвязать только эту NFC-карту?',effect:'Записанные смены и связь агентства с заводом сохранятся. Перезаписывать карту не нужно.',connected:'После отвязки последней карты способ учёта определяет завод.',internal:'После отвязки последней карты:',submit:'Да, отвязать карту',cancel:'Отмена',done:'Карта отвязана. Записанные смены сохранены.',changed:'Настройки карты изменились. Проверь список карт и повтори действие.'},
 pl:{open:'Odłącz kartę',confirm:'Odłączyć tylko tę kartę NFC?',effect:'Zapisane zmiany i połączenie agencji z zakładem pozostaną. Nie trzeba ponownie zapisywać karty.',connected:'Po odłączeniu ostatniej karty obowiązuje sposób ewidencji ustawiony przez zakład.',internal:'Po odłączeniu ostatniej karty:',submit:'Tak, odłącz kartę',cancel:'Anuluj',done:'Karta odłączona. Zapisane zmiany pozostały bez zmian.',changed:'Ustawienia karty się zmieniły. Sprawdź listę kart i spróbuj ponownie.'},
 uk:{open:'Відв’язати картку',confirm:'Відв’язати лише цю NFC-картку?',effect:'Записані зміни й зв’язок агенції із заводом збережуться. Перезаписувати картку не потрібно.',connected:'Після відв’язування останньої картки діє спосіб обліку, налаштований заводом.',internal:'Після відв’язування останньої картки:',submit:'Так, відв’язати картку',cancel:'Скасувати',done:'Картку відв’язано. Записані зміни збережено.',changed:'Налаштування картки змінилися. Перевір список карток і повтори дію.'},
 en:{open:'Detach card',confirm:'Detach only this NFC card?',effect:'Recorded shifts and the agency–factory connection will remain. You do not need to rewrite the card.',connected:'After the last card is detached, the factory’s timekeeping settings apply.',internal:'After detaching the last card:',submit:'Yes, detach card',cancel:'Cancel',done:'Card detached. Recorded shifts were kept.',changed:'Card settings changed. Check the card list and try again.'},
} as const;

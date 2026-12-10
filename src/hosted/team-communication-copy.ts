const text={
 en:{inbox:'Inbox',sent:'Sent',unread:'Unread',selection:'Selected: {{count}}',open:'New message',empty:'No messages here yet.',all:'Select all',none:'Clear selection',tooMany:'Choose up to 100 recipients per message.',replying:'Reply to {{name}}',filters:'Show messages',compose:'New message',fields:'Recipient options',defaultSend:'Message recipients'},
 ru:{inbox:'Входящие',sent:'Отправленные',unread:'Непрочитанные',selection:'Выбрано: {{count}}',open:'Новое сообщение',empty:'Здесь пока нет сообщений.',all:'Выбрать всех',none:'Снять выбор',tooMany:'На одно сообщение можно выбрать до 100 получателей.',replying:'Ответ: {{name}}',filters:'Показать сообщения',compose:'Новое сообщение',fields:'Получатели',defaultSend:'Получатели сообщения'},
 pl:{inbox:'Odebrane',sent:'Wysłane',unread:'Nieprzeczytane',selection:'Wybrano: {{count}}',open:'Nowa wiadomość',empty:'Nie ma tu jeszcze wiadomości.',all:'Zaznacz wszystkich',none:'Wyczyść wybór',tooMany:'Jedna wiadomość może mieć maksymalnie 100 odbiorców.',replying:'Odpowiedź do: {{name}}',filters:'Pokaż wiadomości',compose:'Nowa wiadomość',fields:'Odbiorcy',defaultSend:'Odbiorcy wiadomości'},
 uk:{inbox:'Вхідні',sent:'Надіслані',unread:'Непрочитані',selection:'Вибрано: {{count}}',open:'Нове повідомлення',empty:'Тут поки немає повідомлень.',all:'Вибрати всіх',none:'Зняти вибір',tooMany:'Одне повідомлення можна надіслати щонайбільше 100 одержувачам.',replying:'Відповідь: {{name}}',filters:'Показати повідомлення',compose:'Нове повідомлення',fields:'Одержувачі',defaultSend:'Одержувачі повідомлення'}
};
export const teamCommunicationCopy=(language:string|undefined)=>text[(language??'en').split('-')[0] as keyof typeof text]??text.en;

const shortcuts={
 en:{agency:'Write to the agency',leader:'Write to the foreman',workers:'Write to workers',chooseSite:'Choose a worksite to see its recipients.'},
 pl:{agency:'Napisz do agencji',leader:'Napisz do brygadzisty',workers:'Napisz do pracowników',chooseSite:'Wybierz miejsce pracy, aby zobaczyć odbiorców.'},
 ru:{agency:'Написать агентству',leader:'Написать руководителю',workers:'Написать работникам',chooseSite:'Выбери площадку, чтобы увидеть получателей.'},
 uk:{agency:'Написати агенції',leader:'Написати керівнику',workers:'Написати працівникам',chooseSite:'Вибери майданчик, щоб побачити одержувачів.'}
};
export const teamMessageShortcuts=(language:string|undefined)=>shortcuts[(language??'en').split('-')[0] as keyof typeof shortcuts]??shortcuts.en;

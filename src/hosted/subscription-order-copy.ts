const words={
 pl:{plans:'Pakiety miesięczne',upTo:'Do {n} miejsc',add:'Dodaj miejsca',limit:'Do {n} dodatkowych miejsc',base:'Cena pakietu',available:'Wolne miejsca w tym pakiecie',shortfall:'Brakuje miejsc w tym pakiecie',extras:'Dodatkowe miejsca',month:'mies.',monthly:'Razem miesięcznie',back:'Wstecz',number:'Liczba dodatkowych miejsc'},
 ru:{plans:'Месячные тарифы',upTo:'До {n} мест',add:'Добавить места',limit:'До {n} допмест',base:'Цена тарифа',available:'Свободно с этим тарифом',shortfall:'Не хватает мест в этом тарифе',extras:'Добавленные места',month:'мес.',monthly:'Итого в месяц',back:'Назад',number:'Количество дополнительных мест'},
 uk:{plans:'Місячні тарифи',upTo:'До {n} місць',add:'Додати місця',limit:'До {n} додаткових місць',base:'Ціна тарифу',available:'Вільно з цим тарифом',shortfall:'Бракує місць у цьому тарифі',extras:'Додані місця',month:'міс.',monthly:'Разом на місяць',back:'Назад',number:'Кількість додаткових місць'},
 en:{plans:'Monthly plans',upTo:'Up to {n} seats',add:'Add seats',limit:'Up to {n} extra seats',base:'Plan price',available:'Seats left with this plan',shortfall:'Seats short with this plan',extras:'Added seats',month:'mo.',monthly:'Monthly total',back:'Back',number:'Number of extra seats'}
};
export function subscriptionOrderCopy(lang:string){return words[lang as keyof typeof words]??words.en}

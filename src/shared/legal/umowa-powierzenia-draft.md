# Umowa powierzenia przetwarzania danych osobowych — PROJEKT

> **DRAFT / DO WERYFIKACJI PRAWNIKA — dokument nieobowiązujący.**
> Projekt przygotowany 2027-01-02 na podstawie audytu prawnego Timeax.
> Nie jest publikowany w aplikacji i nie jest zawierany z klientami do czasu
> akceptacji przez prawnika oraz uzupełnienia danych operatora
> (miejsca oznaczone `[DO UZUPEŁNIENIA: ...]`).

zawarta pomiędzy:

1. **Administratorem** — organizacją korzystającą z Timeax (agencją pracy
   tymczasowej albo zakładem pracy), zwaną dalej „Administratorem", a
2. **Podmiotem przetwarzającym** — [DO UZUPEŁNIENIA: nazwa usługodawcy
   Timeax, adres, NIP/REGON/KRS], zwanym dalej „Podmiotem przetwarzającym",
   prowadzącym serwis Timeax (timeax.pl). Docelowo usługodawcą ma być
   Xoven Technology (firma w organizacji); w okresie przejściowym Timeax
   działa w ramach preinkubacji Wybieram Toruń. [DO POTWIERDZENIA PRZEZ
   PRAWNIKA I INKUBATOR: kto jest podmiotem przetwarzającym i administratorem
   danych kont w okresie przejściowym oraz w jakim trybie umowa przejdzie
   na Xoven Technology po jej otwarciu — cesja, aneks czy ponowna akceptacja.]

## §1. Przedmiot i czas powierzenia

1. Administrator powierza Podmiotowi przetwarzającemu przetwarzanie danych
   osobowych w zakresie niezbędnym do świadczenia usługi Timeax: ewidencji
   czasu pracy, grafików, rozliczeń i pasków wynagrodzeń, komunikacji
   z pracownikami oraz wsparcia technicznego.
2. Powierzenie trwa przez okres korzystania przez Administratora z Timeax
   i wygasa wraz z zakończeniem współpracy, z zastrzeżeniem §9.
3. Podmiot przetwarzający przetwarza dane wyłącznie na udokumentowane
   polecenie Administratora, którym jest w szczególności korzystanie
   z funkcji panelu Timeax, chyba że obowiązek przetwarzania nakłada prawo;
   w takim przypadku Podmiot przetwarzający informuje Administratora przed
   rozpoczęciem przetwarzania, o ile prawo tego nie zabrania.

## §2. Kategorie osób i danych

1. Kategorie osób: pracownicy i pracownicy tymczasowi Administratora,
   brygadziści, użytkownicy panelu Administratora, osoby zapraszane do
   Timeax, księgowy Administratora korzystający z linku dostępowego.
2. Kategorie danych: imię i nazwisko, adres e-mail, godziny pracy i grafik,
   oznaczenia NFC (czas i miejsce pracy), stawki, potrącenia i kwoty
   brutto/netto, przyczyny nieobecności (w tym choroba, bez diagnozy)
   i komentarze do nich, wiadomości w aplikacji, historia zmian wpisów,
   dane zaproszeń, zgłoszenia wsparcia i dane diagnostyczne.
3. Administrator oświadcza, że ma podstawę prawną przetwarzania powierzonych
   danych, w tym — jeżeli dotyczy — podstawę z art. 9 ust. 2 RODO dla
   przyczyn nieobecności, oraz że poinformował osoby, których dane dotyczą,
   o zasadach ewidencji czasu pracy. [DO POTWIERDZENIA PRZEZ PRAWNIKA:
   podstawa dla kategorii „choroba" i zakres obowiązków informacyjnych.]

## §3. Obowiązki Podmiotu przetwarzającego

1. Przetwarza dane wyłącznie w celu świadczenia usługi Timeax; nie sprzedaje
   danych i nie wykorzystuje ich do własnych celów marketingowych ani do
   trenowania modeli sztucznej inteligencji.
2. Zapewnia, że osoby upoważnione do przetwarzania zobowiązały się do
   zachowania tajemnicy. Dostęp operatora do danych panelu w ramach wsparcia
   jest ograniczony do zakresu potrzebnego do rozwiązania zgłoszenia
   i nie obejmuje haseł użytkowników.
3. Stosuje środki techniczne i organizacyjne odpowiednie do ryzyka (art. 32
   RODO), w szczególności: szyfrowanie transmisji, kontrolę dostępu według
   ról, separację danych organizacji, rejestrowanie zmian wpisów, kopie
   zapasowe u dostawców infrastruktury. [DO UZUPEŁNIENIA: załącznik
   z opisem środków bezpieczeństwa po weryfikacji prawnika.]
4. Biorąc pod uwagę charakter przetwarzania, pomaga Administratorowi —
   w miarę możliwości — wywiązać się z obowiązków odpowiadania na żądania
   osób, których dane dotyczą (dostęp, kopia, sprostowanie, usunięcie,
   ograniczenie, przenoszenie). Samodzielny eksport zestawień godzin do
   pliku Excel jest dostępny w panelu; pozostałe żądania realizowane są
   przez wsparcie w terminie umożliwiającym Administratorowi odpowiedź
   w terminie z art. 12 RODO.

## §4. Subprocesorzy (dalsze podmioty przetwarzające)

1. Administrator wyraża ogólną zgodę na korzystanie przez Podmiot
   przetwarzający z subprocesorów wymienionych w załączniku „Lista
   subprocesorów Timeax" (`subprocesorzy.md`).
2. Podmiot przetwarzający informuje Administratora o planowanej zmianie
   subprocesora z co najmniej 14-dniowym wyprzedzeniem [DO POTWIERDZENIA
   PRZEZ PRAWNIKA: termin i forma sprzeciwu]; Administrator może wnieść
   sprzeciw z ważnych przyczyn związanych z ochroną danych.
3. Podmiot przetwarzający nakłada na subprocesorów obowiązki ochrony danych
   nie mniej rygorystyczne niż wynikające z niniejszej umowy i odpowiada za
   ich działania jak za własne.
4. Przekazywanie danych poza Europejski Obszar Gospodarczy odbywa się
   wyłącznie przy zastosowaniu mechanizmów z rozdziału V RODO (w szczególności
   standardowych klauzul umownych lub decyzji o adekwatności, np. Data
   Privacy Framework), zgodnie z załącznikiem. [DO WERYFIKACJI PRAWNIKA:
   mechanizm dla każdego subprocesora spoza EOG.]

## §5. Asystent AI

1. Treść zapytań użytkowników do asystenta Timeax może być przetwarzana
   przez Google (model Gemini) jako subprocesora, w zakresie opisanym
   w polityce prywatności. Godziny, kwoty, stawki, potrącenia, nazwiska
   i przyczyny nieobecności z danych panelu nie są wysyłane do modelu
   w celu sformułowania dokładnej odpowiedzi; model otrzymuje co najwyżej
   zagregowane liczby.
2. Wprowadzanie głosowe realizuje przeglądarka użytkownika; w Chrome
   rozpoznawanie mowy zwykle odbywa się na serwerach Google.
3. Decyzje o godzinach, nieobecnościach i wynagrodzeniu podejmuje człowiek
   po stronie Administratora; asystent jedynie przygotowuje propozycje
   wymagające potwierdzenia.

## §6. Księgowy Administratora

Udostępnienie księgowemu linku do pasków wynagrodzeń następuje na polecenie
i odpowiedzialność Administratora. Księgowy jest odrębnym odbiorcą danych;
Administrator odpowiada za to, że księgowy jest uprawniony do ich
przetwarzania. Link działa do 30 dni i może zostać odwołany przez
Administratora w każdej chwili.

## §7. Naruszenia ochrony danych

1. Podmiot przetwarzający zgłasza Administratorowi naruszenie ochrony
   powierzonych danych bez zbędnej zwłoki, nie później niż w ciągu
   48 godzin od jego stwierdzenia [DO POTWIERDZENIA PRZEZ PRAWNIKA: termin],
   przekazując informacje potrzebne do oceny obowiązku zgłoszenia do Prezesa
   UODO i zawiadomienia osób, których dane dotyczą.
2. Podmiot przetwarzający współpracuje przy wyjaśnianiu naruszenia
   i ograniczaniu jego skutków.

## §8. Audyt

Administrator może — po uprzednim powiadomieniu i w godzinach pracy —
przeprowadzić audyt przetwarzania powierzonych danych, samodzielnie lub przez
upoważnionego audytora, w zakresie niezbędnym do wykazania zgodności
z art. 28 RODO. Podmiot przetwarzający udostępnia informacje i dokumenty
potrzebne do takiego wykazania, z poszanowaniem tajemnicy innych klientów.

## §9. Zakończenie współpracy

1. Po zakończeniu współpracy Podmiot przetwarzający — według wyboru
   Administratora — zwraca powierzone dane (w szczególności eksport zestawień
   godzin do pliku Excel) albo usuwa je i usuwa istniejące kopie, chyba że
   prawo nakazuje ich przechowywanie.
2. Okres na eksport po zamknięciu panelu: [DO UZUPEŁNIENIA: np. 30 dni od
   zakończenia współpracy — do potwierdzenia przez prawnika i operatora].
3. Dowody akceptacji regulaminu mogą być przechowywane po zakończeniu
   współpracy przez okres potrzebny do obrony przed roszczeniami
   [DO POTWIERDZENIA PRZEZ PRAWNIKA: okres].

## §10. Postanowienia końcowe

1. W sprawach nieuregulowanych stosuje się RODO i prawo polskie.
2. Umowa może być zawarta przez akceptację elektroniczną przy rejestracji
   panelu organizacji, wraz z regulaminem, z zapisem wersji dokumentu,
   jego skrótu SHA-256 i czasu akceptacji. [DO POTWIERDZENIA PRZEZ PRAWNIKA:
   wystarczalność tej formy zawarcia.]
3. Zmiany umowy wymagają formy dokumentowej; zmiana listy subprocesorów
   następuje w trybie §4 ust. 2.

Załącznik: Lista subprocesorów Timeax (`subprocesorzy.md`).

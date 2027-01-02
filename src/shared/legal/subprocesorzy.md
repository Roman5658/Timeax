# Lista subprocesorów Timeax — PROJEKT

> **DRAFT / DO WERYFIKACJI PRAWNIKA — dokument nieobowiązujący.**
> Załącznik do projektu umowy powierzenia przetwarzania danych
> (`umowa-powierzenia-draft.md`). Stan na 2027-01-02, na podstawie kodu
> aplikacji. Lokalizacje i mechanizmy transferu poza EOG wymagają
> potwierdzenia w aktualnych DPA dostawców.

| Subprocesor | Rola w Timeax | Jakie dane | Lokalizacja / transfer |
|---|---|---|---|
| Render | Hosting aplikacji Timeax (serwis timeax-staging-frankfurt) | Wszystkie dane panelu w czasie działania aplikacji, logi serwera | Frankfurt (UE) |
| Supabase | Baza danych i logowanie użytkowników | Dane kont i paneli, godziny, stawki, wiadomości, subskrypcje push | [DO UZUPEŁNIENIA: region bazy danych projektu] |
| Cloudflare | Ochrona i dostarczanie ruchu sieciowego (proxy/CDN) | Dane techniczne połączenia: adres IP, nagłówki żądań | Sieć globalna; [DO WERYFIKACJI: mechanizm transferu poza EOG] |
| Resend | Wysyłka zaproszeń do pracowników i kopii zgłoszeń wsparcia | Imię, nazwisko, adres e-mail zapraszanych; treść zgłoszeń wsparcia | [DO WERYFIKACJI: lokalizacja i mechanizm transferu poza EOG] |
| AZ.pl | Wysyłka kodów logowania pocztą | Adres e-mail, treść wiadomości z kodem | Polska (UE) [DO POTWIERDZENIA: czy kody faktycznie wysyła AZ.pl, czy inny nadawca] |
| Google (Gemini) | Model językowy asystenta Timeax | Treść zapytań do asystenta i wcześniejsze wiadomości użytkownika z rozmowy, język, rola, ekran; bez dokładnych godzin, kwot, stawek i nazwisk z panelu | [DO WERYFIKACJI: region przetwarzania i mechanizm transferu poza EOG; warunki braku trenowania na danych API] |
| Google (FCM) / Apple / Mozilla | Dostarczanie powiadomień push | Subskrypcja push przeglądarki, treść powiadomienia (np. o pasku wynagrodzenia lub zmianie) | Zależnie od usługi; [DO WERYFIKACJI: mechanizm transferu poza EOG] |
| Dostawca przeglądarki użytkownika (np. Google w Chrome) | Rozpoznawanie mowy przy wprowadzaniu głosowym do asystenta | Nagranie głosu użytkownika | Poza kontrolą Timeax; informacja w polityce prywatności |

Uwagi:

- Księgowy agencji korzystający z linku dostępowego **nie** jest
  subprocesorem Timeax — jest odrębnym odbiorcą wskazanym przez agencję
  (administratora).
- Timeax nie używa narzędzi analityki internetowej ani reklamowych
  trackerów (stan na 2027-01-02, zweryfikowano w kodzie).
- Zmiana listy następuje w trybie §4 projektu umowy powierzenia
  (powiadomienie z wyprzedzeniem i prawo sprzeciwu administratora).

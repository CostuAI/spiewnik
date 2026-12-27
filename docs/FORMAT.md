# Format śpiewnika (.md)

Każdy śpiewnik to **jeden plik `.md`** w katalogu `books/`. Dodanie poprawnego pliku dodaje nowy śpiewnik
na stronie (bez restartu — wystarczy odświeżyć stronę); zmiana pliku od razu zmienia treść.
Pliki zaczynające się od `_` (np. `_szablon.md`) i `README.md` są ignorowane — dobre na szkice.

Gotowy wzór do skopiowania: [`books/_szablon.md`](../books/_szablon.md). Pojedynczą pieśń można też edytować z przeglądarki: w czytniku obok „Zobacz tekst w źródle” → **Edytuj pieśń (Markdown)** (hasło domyślnie `spiewaj`, sprawdzane przez serwer).

## 1. Nagłówek pliku

Na samym początku, między liniami `---`:

```
---
name: Mój nowy śpiewnik
subtitle: Opis pod nazwą (opcjonalnie)
priority: 4
url: https://adres-oryginalu (opcjonalnie)
id: nowy
---
```

| Pole | Wymagane | Znaczenie |
|---|---|---|
| `name` (`nazwa`) | tak | nazwa wyświetlana nad sekcją |
| `subtitle` (`opis`) | nie | podtytuł |
| `priority` (`priorytet`) | nie | kolejność sekcji: **mniejsza liczba = wyżej**; przy równych priorytetach alfabetycznie; śpiewniki bez priorytetu idą na końcu, alfabetycznie |
| `url` | nie | link do oryginału (domyślny dla pieśni) |
| `id` | nie | stały identyfikator (domyślnie z nazwy pliku) |

> **Nie zmieniaj `id` ani numerów pieśni po fakcie** — ulubione zapisane w przeglądarkach używają ich jako klucza.

## 2. Pieśń

```
## 12. Tytuł pieśni
autor: Jan Kowalski
capo: 2
nota: (Ps 23)
biblia: Ps 23,1
biblia-tekst: Pan jest moim pasterzem, nie brak mi niczego.
biblia-url: https://…
url: https://… (źródło tej pieśni)
strona: 14
temat: Krótki opis

[V1]
…
```

- Nagłówek: `## numer. Tytuł`. Numer może być dowolnym tekstem bez spacji i kropki (`12`, `012`, `A3`).
  Bez numeru (`## Tytuł`) pieśni numerowane są automatycznie. Numer musi być unikalny w obrębie pliku.
- Linie `klucz: wartość` zaraz pod nagłówkiem (wszystkie opcjonalne): `autor` (też `author`; wyświetlany pod tytułem pieśni z zachowaniem wielkości liter), `capo`, `nota`, `biblia`, `biblia-tekst`,
  `biblia-url`, `url`, `strona`, `temat`.

## 3. Fragmenty (jak w OpenSong)

Fragment zaczyna się od znacznika w osobnej linii, np. `[V1]`:

| Znacznik | Fragment | Etykieta na stronie |
|---|---|---|
| `[V1]`, `[V2]`… (też `[Z1]`) | zwrotka | Zwrotka 1 |
| `[V]` | zwrotka bez numeru (numerowana automatycznie) | Zwrotka 3 |
| `[C]`, `[C2]` (też `[R]`) | refren | Refren / Refren 2 |
| `[B]` (też `[M]`) | bridge | Bridge |
| `[P]` | przedrefren | Przedrefren |
| `[T]` | tag / zakończenie | Tag |
| `[I]` / `[O]` | intro / outro | Intro / Outro |
| `[V3A]` | zwrotka z literą | Zwrotka 3A |
| `[Solo]`, `[Dowolna nazwa]` | własny fragment | Solo |

Znaczniki są niezależne od wielkości liter; można też pisać pełnymi słowami (`[Refren]`, `[Bridge]`).
Fragmenty tworzą dolny pasek w czytniku (strzałki, lista wyboru), a przycisk **ref** skacze do pierwszego `[C…]`.
Puste linie wewnątrz fragmentu są ignorowane. Tekst bez znacznika (przed pierwszym) trafia do fragmentu „Tekst”.

## 4. Akordy

Do wyboru, można mieszać w jednej pieśni (nie w jednym wierszu):

**a) w środku wiersza** — akord w miejscu, w którym ma stać nad tekstem (po `||` akord, potem dalszy tekst):

```
Albowiem || D tak || G Bóg umiłował świat
```

Akord `D` pojawi się nad „tak”, a `G` nad „Bóg”. Kilka akordów w jednym miejscu oddziel spacjami:
`Ala || D G ma kota`. Akord na początku wiersza: `|| D Albowiem tak Bóg...`.
Jeśli po `||` nie ma już tekstu, akordy trafiają na prawą stronę wiersza (stary zapis nadal działa):

```
Albowiem tak Bóg umiłował świat,  || D G
Że Syna swego jednorodzonego dał, || A D
```

Po `||` akordy są czytane do pierwszego słowa, które nie jest akordem — oddziel akord od tekstu spacją.
Spacja przed `||` zostaje w tekście, więc `Ala || D ma kota` daje „Ala ma kota”, a `boh||G aterem` stawia `G`
nad „aterem” w środku słowa „bohaterem” (bez dodatkowej spacji).
Jeśli w jednym wierszu chcesz i akord w środku, i akordy na końcu: `Ala || D ma kota || G`.

**b) nad tekstem** — jak w OpenSong: linia zaczynająca się od `.` to akordy, a następna linia to tekst.
Pierwsza kolumna jest zarezerwowana (kropka w linii akordów, spacja w linii tekstu), dzięki czemu w edytorze
o stałej szerokości akord stoi dokładnie nad literą, nad którą ma być wyświetlony:

```
.D           G
 Albowiem tak Bóg umiłował świat
```

Wiodąca spacja w linii tekstu jest opcjonalna (jedna pierwsza spacja jest ignorowana); bez niej akord liczy się
od pierwszej litery tekstu, czyli `.D` stoi nad „A”.

**Wiersz instrumentalny** (same akordy, bez tekstu): `|| e A D`.

Akordy zapisujemy po polsku (`h`, `B`, `fis`, `cis`, `Asus4`, `D/Fis`, `(E)`) — transpozycja w czytniku to rozumie.

## 4a. Powtórzenia

Znaczniki powtórzeń widać tylko w edytorze; czytnik pokazuje je graficznie (wielkości tekstu, kursywą szeryfową, w osobnym kolorze — także w trybie ciemnym).

```
/ Pierwszy wiersz powtarzanego fragmentu,  || D G
ostatni wiersz powtarzanego fragmentu /x2  || A D
Ten jeden wiersz śpiewamy trzy razy (x3)
/ Albo tak — też jeden wiersz /x2
Duchu Pana, /x2 Gołębico nieskalana!
```

- `/` na początku pierwszego wiersza i `/x2` na końcu ostatniego — powtórzenie kilku wierszy: po lewej klamra `[` z liczbą powtórzeń.
  Działa też zapis `/: … :/ x 2`, `// … //x2`, `/ x 2`, `/2x`. Samo `/` na końcu (bez liczby) zamyka otwartą klamrę jako ×2.
- `(x2)` na końcu wiersza (albo `/ … /x2` w jednym wierszu) — powtórzenie tego wiersza: liczba po lewej stronie wiersza.
- Oba rodzaje można łączyć (wiersz z `(x2)` wewnątrz klamry).
- `/x2` lub `(x2)` w środku wiersza oznacza powtórzenie frazy: czytnik obejmuje ją cienkimi nawiasami `[ ]` i pokazuje
  liczbę po prawej (`[Duchu Pana,] ×2 Gołębico…`). Fraza zaczyna się od ukośnika `/` (np. `Ala / ma kota /x2`),
  a bez niego — od początku wiersza lub końca poprzedniej frazy (`Dzisiaj jest dzień, /x2 który dał nam Pan, /x2`).
- Klamra bez zamknięcia w tym samym fragmencie jest pomijana (ukośnik znika, klamry nie ma).

## 5. Znaki specjalne i komentarze

- `; komentarz` — linia pomijana.
- `---` w osobnej linii wewnątrz pieśni — pomijana.
- Tekst zaczynający się od `.`, `[`, `;`, `#` lub `\` poprzedź ukośnikiem: `\...i tak dalej`.
- Tekst nie może zawierać `||` (to znacznik akordów w środku wiersza).

## 6. Co jeśli coś jest źle

Błędy nie wywalają strony: wadliwy plik lub pieśń są pomijane, a opis problemu widać na dole **Ustawień**
i w dzienniku serwera (`journalctl --user -u spiewnik.service`). Typowe ostrzeżenia: brak nagłówka `---` / pola `name`,
powtórzony numer pieśni, powtórzone `id` śpiewnika, pieśń bez tekstu, akordy w obu stylach w jednym wierszu.

## Różnice względem OpenSong

Te same znaczniki `[V1] [C] [B] [P] [T]` i ta sama idea linii akordów (`.`). Inaczej: tekst nie wymaga spacji na początku linii
(w `.md` to niewygodne), dochodzą akordy w środku wiersza (`Ala || D ma kota`), akordy po prawej (`|| D G`) oraz nagłówek pliku i pola pieśni. Nie ma znaku `|` do łamania slajdów.

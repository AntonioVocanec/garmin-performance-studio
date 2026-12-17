# GPS-20261217-nutrition-planner-goal-02

17. prosinca 2026. · DEPLOYED & VERIFIED

Izvor builda je `050b0060e952afe3be85fd6bbc89e8aaa1a25a59`. Prethodno aktivno izdanje bilo je `GPS-20261217-nutrition-planner-goal-01`, uz prethodni master `c74662301367b904edae23f299fb90fb972be0f3`.

## Prehrana · Planer obroka i zaključivanje

Kad u dnevniku još nema automatskog cilja, Planer koristi dostupne Garminove ciljeve iz Trendova samo za isti datum. Zadržava unose iz dnevnika. Ručni ciljevi ostaju nepromijenjeni.

## Provjera i aktivacija

- Typecheck i build prošli su. Na završnom buildu prošlo je 40 Chromium scenarija i po 4 u Firefoxu i WebKitu, uključujući nedostupan cilj dnevnika i različit cilj prethodnog dana. Rezultati 151 backend testa odnose se na nepromijenjen backend iz izdanja 01. Fizički uređaji OPEN.
- Nakon SQLite kopije aktiviran je frontend bez restarta. Integritet i strani ključevi uredni, nema razlika u 31 tablici prehrane. Na obje adrese potvrđeni su health, 164 rute i 193 datoteke. Chromium je na 1366 i 390 px provjerio preostale kalorije u Planeru, dnevni cilj, profil i Trendove bez upisa. Service worker bio je blokiran.

## Povrat

U glavnoj kopiji, dok je ovo izdanje aktivno, pokrenuti `py -3.14 -B backups/GPS-20261217-nutrition-planner-goal-02/deliver.py rollback`. Skripta vraća prethodni ulazni HTML i provjerava resurse. Za povrat i poslužiteljskog popravka nakon toga slijediti postupak iz izdanja 01 uz usklađivanje izvora. Zadržati aktivnu bazu s novim unosima i resurse za otvorene tabove. Provjeriti obje adrese i zasebno uskladiti Git i evidenciju izdanja. Kopija baze nalazi se u `backups/GPS-20261217-nutrition-planner-goal-02/database.sqlite3`.

# GPS-20261217-nutrition-planner-parity-01

17. prosinca 2026. · DEPLOYED & VERIFIED

Izvor builda je `d947b7c89c80b6d2816c19abf58bc272ad5927ec`. Prethodno aktivno izdanje bilo je `GPS-20261217-nutrition-goal-percent-01`, uz prethodni master `643f6ce996429563b8b589bab417150bf5943320`.

## Prehrana · Planer obroka i spremljeni unosi

Preporuke i ručni Planer koriste isti zbroj zadržanih stavki. Prvi unos ne nasljeđuje oznake praznog dana. Uklonjena stavka ne prenosi nepotpunost ili procjenu na novi obrok. Za izračun porcija prema proteinima i kalorijama koristi se preciznost dnevnika od tri decimale.

## Provjera i aktivacija

- Typecheck i build prošli su. Prošlo je 50 testova u Chromiumu i po sedam u Firefoxu i WebKitu. Fizički uređaji OPEN.
- U izoliranim QA bazama provjerene su projekcije prvog unosa, zamjene stavke, cijelog obroka i dodatne porcije prema spremljenom dnevniku i Trendovima. Zamjene su simulacije. Test je uklonio stare stavke i evidentirao novi recept zasebnim pozivima API-ja. Provjeren je i prijenos porcije iz Planera do potvrde unosa kroz sučelje.
- Nakon konzistentne SQLite kopije aktiviran je frontend bez restarta. Integritet i strani ključevi uredni, nema razlika u 31 tablici prehrane. Na obje adrese potvrđeni su health, 164 rute i 190 datoteka. Chromium je na 1366 i 390 px provjerio iznose prije i poslije simuliranog dodavanja i zamjene obroka iz stvarnog kataloga, dnevna odstupanja i postotke. Bez produkcijskih upisa.

## Povrat

U glavnoj kopiji, dok je ovo izdanje aktivno, pokrenuti `py -3.14 -B backups/GPS-20261217-nutrition-planner-parity-01/deliver.py rollback`. Skripta vraća prethodni ulazni HTML i provjerava resurse. Zadržati aktivnu bazu s novim unosima i resurse za otvorene tabove. Provjeriti obje adrese i zasebno uskladiti Git i evidenciju izdanja. Kopija baze nalazi se u `backups/GPS-20261217-nutrition-planner-parity-01/database.sqlite3`.

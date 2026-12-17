# GPS-20261217-nutrition-goal-gaps-01

17. prosinca 2026. · DEPLOYED & VERIFIED

Izvor builda je `c7a599851736b6b900411238c66f574e32c86a00`. Prethodno aktivno izdanje bilo je `GPS-20261217-nutrition-macro-goals-01`, uz prethodni master `e08c93304c203d049d4947ec8aed7ddbb9fe31e4`.

## Prehrana · Preostale kalorije i makronutrijenti

Dnevni detalj Trendova i Planer koriste pravilo prikaza iz Mojeg dana. Razliku računamo iz punih vrijednosti, zatim je prikazujemo u cijelim gramima ili kcal. Male razlike koje bi se zaokružile na nulu ostaju vidljive. Detalj vlakana uzima u obzir dostupnu USDA procjenu i čuva prikaz izvora. Nepotpuni podaci ostaju posebno označeni. Izračun porcija i prosjeci razdoblja ostaju isti.

## Provjera i aktivacija

- Typecheck i build prošli su. Prošlo je 49 Chromium scenarija uključujući prošireni katalog i po šest u Firefoxu i WebKitu. Fizički uređaji OPEN.
- Nakon konzistentne SQLite kopije aktiviran je frontend bez restarta. Integritet i strani ključevi uredni, nema razlika u 31 tablici prehrane. Na obje adrese potvrđeni su health, 164 rute i 190 datoteka. Chromium je na 1366 i 390 px provjerio odstupanja od kalorijskog cilja i četiri cilja makronutrijenata u Moj dan, Trendovima i preporukama Planera. Grami proteina, ugljikohidrata i masti uspoređeni su s udjelima iz profila. Bez upisa, grešaka konzole i HTTP pogrešaka.

## Povrat

U glavnoj kopiji, dok je ovo izdanje aktivno, pokrenuti `py -3.14 -B backups/GPS-20261217-nutrition-goal-gaps-01/deliver.py rollback`. Skripta vraća prethodni ulazni HTML i provjerava resurse. Zadržati aktivnu bazu s novim unosima i resurse za otvorene tabove. Provjeriti obje adrese i zasebno uskladiti Git i evidenciju izdanja. Kopija baze nalazi se u `backups/GPS-20261217-nutrition-goal-gaps-01/database.sqlite3`.

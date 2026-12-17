# GPS-20261217-nutrition-goal-percent-01

17. prosinca 2026. · DEPLOYED & VERIFIED

Izvor builda je `3349bcb3cabe31e241a11524acf8187f37d1637a`. Prethodno aktivno izdanje bilo je `GPS-20261217-nutrition-goal-gaps-01`, uz prethodni master `0dce8f4115de1dea64a16e8ab1e4104136586d9d`.

## Prehrana · Postotak ostvarenja dnevnog cilja

Moj dan, detalj dana u Trendovima te preporuke i ručna simulacija Planera prikazuju postotak iz punog iznosa i dnevnog cilja. Planer uz trake prikazuje i brojčani postotak. Usporedba prije i poslije zadržava oznake procjene, donje granice i malih odstupanja oko 100 %. Postoci iznad cilja ostaju vidljivi. Nema izmjena ciljeva, prijedloga porcija ili prosjeka razdoblja.

## Provjera i aktivacija

- Typecheck i build prošli su. Prošlo je 49 Chromium scenarija uključujući prošireni katalog i po šest u Firefoxu i WebKitu. Fizički uređaji OPEN.
- Nakon konzistentne SQLite kopije aktiviran je frontend bez restarta. Integritet i strani ključevi uredni, nema razlika u 31 tablici prehrane. Na obje adrese potvrđeni su health, 164 rute i 190 datoteka. Chromium je na 1366 i 390 px provjerio postotke i odstupanja za kalorije i četiri makronutrijenta u Moj dan, Trendovima i preporukama Planera. Grami proteina, ugljikohidrata i masti uspoređeni su s udjelima iz profila. Bez upisa, grešaka konzole i HTTP pogrešaka.

## Povrat

U glavnoj kopiji, dok je ovo izdanje aktivno, pokrenuti `py -3.14 -B backups/GPS-20261217-nutrition-goal-percent-01/deliver.py rollback`. Skripta vraća prethodni ulazni HTML i provjerava resurse. Zadržati aktivnu bazu s novim unosima i resurse za otvorene tabove. Provjeriti obje adrese i zasebno uskladiti Git i evidenciju izdanja. Kopija baze nalazi se u `backups/GPS-20261217-nutrition-goal-percent-01/database.sqlite3`.

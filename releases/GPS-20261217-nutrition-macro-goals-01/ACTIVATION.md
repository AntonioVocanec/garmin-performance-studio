# GPS-20261217-nutrition-macro-goals-01

17. prosinca 2026. · DEPLOYED & VERIFIED

Izvor builda je `8017caa1fa60a21abed71f5f1ecbfc6b88e147d6`. Prethodno aktivno izdanje bilo je `GPS-20261217-training-load-v32-01`, uz prethodni master `78a0592bbd30353f5234ea54ee9fcbee611f22e7`.

## Prehrana · Dnevni ciljevi makronutrijenata

Moj dan, detalji odabranog dana u Trendovima te preporuke i ručna simulacija Planera prikazuju dnevne ciljeve proteina, ugljikohidrata, masti i vlakana u cijelim gramima. Planer sada uz preostalu količinu prikazuje i cilj. Zadržane su izvorne vrijednosti i preciznost računanja porcija. Prosjeci razdoblja i dalje koriste ciljeve pojedinačnih datuma.

## Provjera i aktivacija

- Typecheck i build prošli su. Prošla su četiri ciljana backend testa, 46 Chromium scenarija uključujući prošireni katalog i po četiri u Firefoxu i WebKitu. Fizički uređaji OPEN.
- Nakon konzistentne SQLite kopije aktiviran je frontend bez restarta. Integritet i strani ključevi uredni, nema razlika u 31 tablici prehrane. Na obje adrese potvrđeni su health, 164 rute i 190 datoteka. Chromium je na 1366 i 390 px provjerio četiri dnevna cilja u Moj dan, Trendovima i preporukama Planera. Grami proteina, ugljikohidrata i masti uspoređeni su s udjelima iz profila. Bez upisa, grešaka konzole i HTTP pogrešaka.

## Povrat

U glavnoj kopiji, dok je ovo izdanje aktivno, pokrenuti `py -3.14 -B backups/GPS-20261217-nutrition-macro-goals-01/deliver.py rollback`. Skripta vraća prethodni ulazni HTML i provjerava resurse. Zadržati aktivnu bazu s novim unosima i resurse za otvorene tabove. Provjeriti obje adrese i zasebno uskladiti Git i evidenciju izdanja. Kopija baze nalazi se u `backups/GPS-20261217-nutrition-macro-goals-01/database.sqlite3`.

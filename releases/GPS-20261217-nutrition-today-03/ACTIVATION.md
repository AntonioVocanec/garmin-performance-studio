# GPS-20261217-nutrition-today-03

17. prosinca 2026. · DEPLOYED & VERIFIED

Izvor builda je `d91f1ac916937acfc3d0fb3e0e0498e111cb7d63`. Prethodno aktivno izdanje bilo je `GPS-20261217-nutrition-today-02`, uz prethodni master `813135eef1fd77fb43f45f01593634985fb409f6`.

## Prehrana → Trendovi → Dnevna potrošnja

Kartica procjene prikazuje samo jedan iznos mirovanja, za cijeli jučerašnji dan. Uklonjen je redak s djelomičnim mirovanjem i potrošnjom dosad iz objašnjenja procjene. Izračuni, izvorna Garminova mjerenja, povijesni prikaz i prikaz bez dostupne procjene ostali su nepromijenjeni.

## Provjera i aktivacija

- Produkcijski build i typecheck prošli su bez pogrešaka. U izolaciji je prošlo 18 testova u Chromiumu iz energy-balance i nutrition-date te po 4 ciljana testa u Firefoxu i WebKitu. Raspored je provjeren od 320 do 1366 px. Fizički Android i iPhone ostaju OPEN. Izmjena zahvaća samo prikaz i test preglednika.
- Nakon konzistentne SQLite kopije provjereni su integritet i strani ključevi. Shema 21 i svih 31 tablica prehrane bez promjena. Frontend je aktiviran bez restarta poslužitelja.
- Na obje adrese potvrđeni su health, 164 rute, SHA-256 svih 193 datoteka i 55 dodatnih resursa prethodnog izdanja. Chromium je lokalno na 1366 px i preko Tailscalea na 390 px provjerio iznos mirovanja prema jučerašnjem zapisu, odsutnost drugog iznosa, ukupnu procjenu, razliku prema unosu, filtre i prijelaz na jučer i natrag. Bez upisa, grešaka konzole i HTTP pogrešaka. Service worker bio je blokiran.

## Povrat

U glavnoj kopiji, dok je ovo izdanje aktivno, pokrenuti `py -3.14 -B backups/GPS-20261217-nutrition-today-03/deliver.py rollback`. Skripta vraća prethodni ulazni HTML i provjerava resurse. Zadržati aktivnu bazu s novim unosima i resurse za otvorene tabove. Provjeriti obje adrese i zasebno uskladiti Git i evidenciju izdanja. Kopija baze nalazi se u `backups/GPS-20261217-nutrition-today-03/database.sqlite3`.

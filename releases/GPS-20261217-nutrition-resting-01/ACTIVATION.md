# GPS-20261217-nutrition-resting-01

17. prosinca 2026. · DEPLOYED & VERIFIED

Izvor builda je `2de0f7503f23c86041c828625616f963ddcd83ae`. Prethodno aktivno izdanje bilo je `GPS-20261217-nutrition-today-03`, uz prethodni master `685449612915e354026657b94c67117dac6901a3`.

## Prehrana → Moj dan i Trendovi

Garminov automatski cilj i procjena za cijeli dan koriste isti dnevni sažetak i isti izračun. Mirovanju prethodnog kalendarskog dana dodaju se aktivne kalorije odabranog dana. Bez prethodnog mirovanja nema zamjene starijim danom. Nema izmjena ručnih ni ranije pohranjenih konačnih ciljeva. Ciljevi koji se još izračunavaju mogu se promijeniti, uključujući grame iz udjela makronutrijenata. Izmjerena potrošnja ostaje zasebna.

## Provjera i aktivacija

- Produkcijski build i typecheck prošli su bez pogrešaka. U izolaciji je prošlo 150 backend testova i 48 povezanih testova u Chromiumu te po 4 ciljana testa u Firefoxu i WebKitu. Raspored je provjeren od 320 do 1366 px. Fizički Android i iPhone ostaju OPEN.
- Nakon konzistentne SQLite kopije provjereni su integritet i strani ključevi. Shema 21 i svih 31 tablica prehrane bez promjena. Poslužitelj je ponovno pokrenut zbog izmjene Garminova adaptera.
- Na obje adrese potvrđeni su health, 164 rute, SHA-256 svih 193 datoteka i 54 dodatnih resursa prethodnog izdanja. Chromium je lokalno na 1366 px i preko Tailscalea na 390 px provjerio jednakost automatskog cilja u profilu, dnevniku i Trendovima, iznos mirovanja prema jučerašnjem zapisu, odsutnost drugog iznosa, ukupnu procjenu, razliku prema unosu, filtre i prijelaz na jučer i natrag. Bez upisa, grešaka konzole i HTTP pogrešaka. Service worker bio je blokiran.

## Povrat

U glavnoj kopiji, dok je ovo izdanje aktivno, pokrenuti `py -3.14 -B backups/GPS-20261217-nutrition-resting-01/deliver.py rollback`. Skripta vraća prethodni ulazni HTML i adapter, ponovno pokreće servis i provjerava resurse. Zadržati aktivnu bazu s novim unosima i resurse za otvorene tabove. Provjeriti obje adrese i zasebno uskladiti Git i evidenciju izdanja. Kopija baze nalazi se u `backups/GPS-20261217-nutrition-resting-01/database.sqlite3`.

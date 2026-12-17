# GPS-20261217-nutrition-today-02

17. prosinca 2026. · DEPLOYED & VERIFIED

Izvor builda je `648bd72603b334754243e6f540aeb453409d6062`, uključujući `06fef6eecfa129e69198fbfb8348ced882136c1c`. Prethodno aktivno izdanje bilo je `GPS-20261217-nutrition-calorie-averages-01`, uz prethodni master `398f0a1e378d6cc456fea5648f2a337c3de20d68`.

## Prehrana → Trendovi

- Današnji unos i osobni cilj prikazani su odvojeno od prosjeka razdoblja. Za izračun prema Garminu mogu se otvoriti zbrojevi i broj završenih dana. Potvrda današnjeg dnevnika ne zaključuje mjerenje potrošnje.
- Dnevna potrošnja danas ističe postojeću procjenu za cijeli dan. Aktivnim kalorijama dodaje se mirovanje prethodnog kalendarskog dana. Garminovo dosadašnje očitanje ostaje vidljivo zasebno. Ako nema potrebnih podataka, prikaz ostaje na dosadašnjim očitanjima. Povijesni dani zadržavaju svoje podatke.
- Osobni ciljevi, Garminov izvor, povijest i obračun zaključenih dana ostali su nepromijenjeni.

## Provjere

- Produkcijski build i typecheck prošli su bez pogrešaka. U izolaciji je prošlo svih 150 testova iz test_daily_summary_calories i test_nutrition, uključujući prijelaz godine i izostanak prethodnog dana. Prošlo je 48 relevantnih scenarija u Chromiumu i po 4 u Firefoxu i WebKitu. Raspored je provjeren od 320 do 1366 px. Fizički Android i iPhone ostaju OPEN.
- Konzistentna SQLite kopija i aktivna baza prošle su provjeru integriteta i stranih ključeva. Shema 21 i 31 tablica prehrane bez promjena. Aktiviran je verificirani frontend bez restarta poslužitelja.
- Na obje adrese potvrđeni su health, 164 rute, SHA-256 svih 193 datoteka i 55 dodatnih resursa prethodnog izdanja. Chromium je lokalno na 1366 px i preko Tailscalea na 390 px neovisno preračunao današnju razliku prema cilju, prosjek razdoblja, zbroj razlika prema potrošnji i procjenu iz prethodnog mirovanja. Provjereni su filtri, promjena dana u oba smjera i širina prikaza. Bez upisa, grešaka konzole i HTTP pogrešaka. Service worker bio je blokiran.

## Povrat

U glavnoj kopiji, dok je ovo izdanje aktivno, pokrenuti `py -3.14 -B backups/GPS-20261217-nutrition-today-02/deliver.py rollback`. Skripta provjerava i vraća prethodni ulazni HTML i provjerava resurse. Zadržati resurse za otvorene tabove i aktivnu bazu sa svim novim unosima. Provjeriti obje adrese i zasebno uskladiti Git i evidenciju izdanja. Kopija baze nalazi se u `backups/GPS-20261217-nutrition-today-02/database.sqlite3`.

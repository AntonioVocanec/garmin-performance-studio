# GPS-20261210-training-decision-polish-01

Pregled → Trening → Današnji trening odjeljuje Runna plan, namjeru, subjektivni osjećaj, sažetak i mjerenja. Izvori i prethodni dani dostupni su u proširivom odjeljku. Trajanje sna i medijan prikazuju se u satima i minutama. Opterećenje se prikazuje na najviše jednu decimalu.

Aktiviran je provjereni QA build. Izvorni commit pokriva karticu i njezine testove. Ranije aktivne lokalne izmjene izvan opsega zadržane su i popisane kontrolnim zbrojevima u manifestu. Aktivacija je izvršena bez restarta. QA typecheck i build prošli su uz 18 ciljanih Chromium i 18 Firefox scenarija. Dodatni Chromium scenarij provjerio je dostupnost lokalnog čitanja na 390 CSS px.

Produkcijski Chromium smoke pozvao je stvarni API odluke uz simulirani prateći dashboard. Na stvarnom zapisu 9. prosinca 2026. prikazano je 7 h 1 min sna i medijan 6 h 29 min. Potvrđena su 104 resursa novog izdanja i 28 zadržanih resursa prethodnog izdanja na obje adrese. SQLite v18 ima valjan integritet i nula povreda stranih ključeva. Svih 40 tablica sadržajno je jednako sigurnosnoj kopiji. Fizički uređaji ostaju OPEN.

## Povrat

Konzistentna kopija baze, prethodni frontend i dvije prethodne izvorne datoteke nalaze se u backups/GPS-20261210-training-decision-polish-01. Dok je ovo izdanje aktivno, iz korijena projekta izvršiti py -3.14 -B backups/GPS-20261210-training-decision-polish-01/deploy.py rollback. Povrat obnavlja GPS-20261210-training-decision-sleep-01 bez vraćanja baze i bez prepisivanja Git povijesti.

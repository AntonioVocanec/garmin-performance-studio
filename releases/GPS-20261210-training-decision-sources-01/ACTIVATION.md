# GPS-20261210-training-decision-sources-01

Pregled → Trening → Današnji trening → Izvori i prethodni dani sada prikazuje Runna plan, zdravstvena mjerenja, prethodno opterećenje te prehranu i dnevnik u zasebnim cjelinama. Vrijeme dohvata mjerenja vidljivo je odvojeno od posljednjeg pokušaja izvora. Opterećenje je grupirano po prozorima od 1, 3 i 7 dana, a energija se prikazuje s najviše jednom decimalom.

Aktiviran je provjereni QA build. Izvorni commit pokriva komponentu i pripadajući test. Ranije aktivne lokalne izmjene izvan opsega zadržane su i popisane kontrolnim zbrojevima u manifestu. Aktivacija je izvršena bez restarta. QA typecheck i build prošli su uz sedam ciljanih Chromium i sedam Firefox scenarija.

Produkcijski Chromium smoke pozvao je stvarni API odluke uz simulirani prateći dashboard na 1366 i 390 CSS px. Provjereni su prošireni izvori, odvojene vremenske oznake, tri prozora opterećenja, prikaz energije, pristup poveznicama i format sna u satima i minutama. Na obje adrese potvrđena su 104 resursa novog izdanja i dostupnost 28 resursa prethodnog izdanja. SQLite v18 ima valjan integritet i nula povreda stranih ključeva. Svih 40 tablica sadržajno je jednako sigurnosnoj kopiji. Fizički uređaji ostaju OPEN.

## Povrat

Konzistentna kopija baze, prethodni frontend i dvije prethodne izvorne datoteke nalaze se u backups/GPS-20261210-training-decision-sources-01. Dok je ovo izdanje aktivno, iz korijena projekta izvršiti py -3.14 -B backups/GPS-20261210-training-decision-sources-01/deploy.py rollback. Povrat obnavlja GPS-20261210-training-decision-polish-01 bez vraćanja baze i bez prepisivanja Git povijesti.

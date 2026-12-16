# GPS-20261216-run-insights-01

## Analiza trčanja

- Arhiva daje prednost podacima koji mogu upotpuniti usporedbu. Prikazuje pokrivenost vremenom i oporavkom u intervalima. Dohvat vremena i dalje traži zasebno dopuštenje.
- Usporedba početka i kraja unutar istog intervalnog treninga prikazuje tempo, puls, snagu i oporavak. Različiti odmori ograničavaju tumačenje.
- Može se pratiti do pet osobnih pitanja. Vrijeme od prethodne dužine i energetska razlika dan prije imaju vlastita pravila. Energetska razlika koristi potvrđen unos i Garminov ukupni iznos iz sažetka dohvaćenog nakon završetka dana.
- Prikaz po kilometrima objašnjava zašto dionice nisu usporedive. Na zahtjev se iz izvornih mjerenja uspoređuje puls svakih 500 m.
- Za jedan prepoznati trening lokalni izračun može početi ranije. Ručno osvježavanje i dalje pokreće provjeru.

## Provjera i aktivacija

Izvorni commit `083ed3dd8fa4f462e7e3d8501f2a582e0dc3376d`. Prvi potpuni prolaz kroz 870 testova u Pythonu i naknadnih 375 ciljanih provjera analize trčanja završili su uspješno. Svelte provjera završila je bez grešaka i upozorenja. U prvom prolazu kroz preglednike prošla su 292 od 306 scenarija. Nakon popravaka i ponovnih provjera prošli su svi ciljani scenariji za analizu trčanja u Chromiumu, WebKitu i Firefoxu. Cijeli paket Playwright i fizički uređaji nisu testirani.

Na aktivnoj verziji prošla su sva 24 scenarija, od toga 21 u prvom prolazu. Dvije provjere prošle su pri ponavljanju bez promjene koda. Treća je očekivala pogrešan broj polukilometara pa je očekivanje provjereno prema zajedničkoj udaljenosti. Brojač odmora zahtijeva zasebnu korekciju za dostupno mjerenje na 30 sekundi. Provjerene su datoteke i API rute na obje aktivne adrese, integritet baze i strani ključevi. Shema baze nije promijenjena.

## Povrat

Nakon provjere aktivne verzije i lokalnih promjena pokreni `py -3.14 backups/GPS-20261216-run-insights-01/deliver.py rollback` iz korijena projekta. Skripta vraća prethodnu ulaznu stranicu i prethodno postojeće promijenjene module, ponovno pokreće poslužitelj i provjerava datoteke. Povrat izvora u Gitu zahtijeva zaseban pregled i commit.

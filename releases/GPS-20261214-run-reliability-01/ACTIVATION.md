# GPS-20261214-run-reliability-01

Aktivirano 2026-12-14T04:54:02.644300+01:00. Izvor `e5129d8856b0a4b85a56436a0cdc8b28a633d325`. Prethodno izdanje `GPS-20261214-overview-v1331-01`.

## Ispravci u Analizi trčanja i Pregledu

- Pregled otvara odabranu aktivnost ili njezinu analizu. Na dan bez trčanja plan nudi poveznicu na zadnje dostupno trčanje s njegovim datumom.
- Tijekom privremenog ograničenja Garmina prikaz zadržava dostupne rezultate za istu seriju. Odbrojavanje i ručni nastavak sprječavaju ponavljanje zahtjeva u petlji.
- Usporedba pulsa razlikuje izjednačene rezultate od obrata smjera. Sažetak intervala prikazuje mjerenja i idući korak prije detaljne provjere uzorka.

## Provjera i aktivacija

Prošli su izgradnja, `pnpm check`, 614 Python testova, 116 ciljanih provjera u Chromiumu i po 46 u Firefoxu i WebKitu. Kretanje kroz kartice provjereno je u zasebnom prolazu nakon isteka vremena pri paralelnom radu. Vite upozorava na veličinu paketa, a Starlette na zastarjelu testnu ovisnost. Cijeli skup Playwright testova i fizički telefoni ostaju izvan ove provjere.

Prošlo je 11 produkcijskih scenarija čitanja. Na obje postojeće adrese provjereno je po 164 aktivnih datoteka, 41 prethodnih resursa i 139 API putanja. Ulazna stranica zamijenjena je atomarno. Poslužitelj je ostao pokrenut. Provjere integriteta i stranih ključeva prošle su prije i nakon aktivacije bez promjene sheme.

## Povrat

Nakon provjere zadnjeg aktivnog izdanja i lokalnih promjena pokreni `py -3.14 backups/GPS-20261214-run-reliability-01/deliver.py rollback` iz korijena projekta. Skripta vraća prethodnu ulaznu stranicu i provjerava njezine datoteke. Povrat izvora u Gitu zahtijeva zaseban pregled i commit.

# GPS-20261216-run-cycle-01

## Analiza trčanja

- Zaključak odgovara na četiri pitanja o izvedbi, razlikama, mogućim doprinosima i pouzdanosti. Kad se otvori pojedina provjera, zaključak prikazuje nalaze za odabranu rutu, osobno pitanje i očekivani puls. Poveznice otvaraju izvor nalaza.
- Dobrovoljna dopuna vremena za posljednjih 90 dana prikazuje pokrivenost i ograničava broj pokušaja dnevno na 4, 12 ili 24. Promjena limita sama ne pokreće dohvat.
- Uspoređuju se prethodna 1, 2, 3, 4 ili 7 cijelih kalendarskih dana. Za zbroj unosa trebaju potpuni potvrđeni dnevnici bez procjena. Usporedba s potrošnjom otvara se na zahtjev. Za sažetak razlike pulsa traže se najmanje tri para bez preklapanja razdoblja. Posebno je označen razmak od početka dužine.
- Osobna procjena pulsa za lagana i regeneracijska cestovna trčanja zahtijeva barem pet usporedivih datuma i tri provjere na ranijim trčanjima. Svaka provjera koristi samo prethodne podatke. Raspon proizlazi iz opaženih pogrešaka. Usporedbe ne dokazuju uzrok.

## Provjera i aktivacija

Izvorni commit `e7f6bb6b345085f6cd49cf2c1de07f74d4ce1b16`. Prošlo je 788 testova u Pythonu. Svelte provjera završila je bez grešaka i upozorenja. Vite je upozorio na veličinu paketa. Pri provjeri u Chromiumu, WebKitu i Firefoxu prošla su 263 od 264 ciljana slučaja. Nakon ispravka pomicanja u WebKitu prošlo je svih 15 ponovljenih otvaranja i sve 42 provjere pogođenih prikaza. Cijeli paket Playwright i fizički uređaji nisu testirani.

Na aktivnoj verziji prošla su sva 22 scenarija, od toga 15 u prvom prolazu. U lokalnoj provjeri ažuriran je naziv tipke za vremenske podatke. Visina se mjeri do kraja četvrtog odgovora, prije dodatnih alata i detalja. Zadržana je granica od 450 px u provjerenom mobilnom prikazu intervala. Zabilježeno je privremeno ograničenje Garminova dohvata. Nije utvrđen jedinstveni uzrok za sva ponavljanja. Provjerene su datoteke i API rute na obje aktivne adrese, integritet baze i strani ključevi. Shema baze nije promijenjena.

Pri šest dodatnih provjera današnje usporedbe jednom je isteklo čekanje na osobno pitanje. Nakon toga prošlo je šest uzastopnih otvaranja pitanja i usporedbi trase. Povremeni zastoj ostaje za praćenje.

## Povrat

Nakon provjere aktivne verzije i lokalnih promjena pokreni `py -3.14 backups/GPS-20261216-run-cycle-01/deliver.py rollback` iz korijena projekta. Skripta vraća prethodnu ulaznu stranicu i prethodno postojeće promijenjene module, ponovno pokreće poslužitelj i provjerava datoteke. Povrat izvora u Gitu zahtijeva zaseban pregled i commit.

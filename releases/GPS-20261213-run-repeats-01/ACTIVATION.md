# GPS-20261213-run-repeats-01

Aktivirano 2026-12-13T11:48:47.108289+01:00. Izvor `acdc630391e0a3cf294a32a449cadcc4c73c4944`. Prethodno izdanje `GPS-20261213-nutrition-micros-01`.

## Analiza trčanja

Prikaz razlikuje zadatke intervalnog treninga, stvarna ponavljanja i oporavak tijekom odmora. Prati odabrano ponavljanje i uspoređuje jednak raspored i prethodne UH. Završnica objašnjava različite rezultate širih i užih usporedbi. Za odabrani raspon dostupan je pregled relevantnih namjena. Dodani su razlozi nedostupnosti zapisa, objedinjeni zahtjevi za isti trag i izvoz te obnova postavki. Pravila vrijede prema RUN_CONDITIONS.md.

## Provjera i povrat

Prošli su Vite build, Svelte provjera bez pogrešaka i upozorenja, 546 Python testova i ciljane provjere u Chromiumu (72), Firefoxu (36) i WebKitu (36). U produkciji je prošlo osam provjera stvarnih treninga bez spremanja promjena na poslužitelju. Prva automatska provjera spremljenog intervala prekoračila je vrijeme čekanja. Pri ponavljanju je provjeren i mrežni zahtjev za odabranu seriju. Širine od 320 do 1.366 px provjerene su u pregledniku. Fizički uređaji nisu testirani.

Nakon ponovnog pokretanja poslužitelja provjereno je svih 164 datoteka na svakoj od dviju postojećih adresa te 137 API putanja. Provjere baze i stranih ključeva prošle su prije i nakon aktivacije bez promjene sheme.

Nakon provjere aktivnog izdanja i lokalnih promjena pokreni `py -3.14 backups/GPS-20261213-run-repeats-01/deliver.py rollback` iz korijena projekta. Skripta vraća prethodnu ulaznu stranicu i šest izmijenjenih modula, ponovno pokreće poslužitelj i provjerava prethodne datoteke. Novi modul ostaje neaktivan. Povrat izvora u Gitu zahtijeva zaseban pregled i commit.

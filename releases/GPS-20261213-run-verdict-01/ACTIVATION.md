# GPS-20261213-run-verdict-01

Aktivirano 2026-12-13T14:14:09.562048+01:00. Izvor `f00a6288a058d2afebf84e1e541d5835aaeb12ff`. Prethodno izdanje `GPS-20261213-usda-catalog-01`.

## Analiza trčanja

Zajednički zaključak sažima ciljni tempo, redoslijed i puls nakon oporavka te dostupnost zajedničkog uzorka UH i izvedbe. Usporedba koristi isti redni broj i ranije datume. Uvjeti imaju zasebnu pokrivenost po mjeri. Prekinuta provjera prikazuje razlog i dopušta nastavak. Povijest može koristiti provjereni prikaz serije. Pravila i ograničenja opisuje RUN_CONDITIONS.md.

## Provjera i povrat

Prošli su Vite build, Svelte provjera bez pogrešaka i upozorenja, 569 Python testova i ciljane provjere u Chromiumu (83), Firefoxu (42) i WebKitu (42). Prilagođene su provjere navigacije, Pregleda i Laboratorija. U prvom produkcijskom prolazu jedna je provjera bila pogrešno umetnuta u lokalnu skriptu, a druga je zatekla ograničen dohvat plana i pulsa. Nakon ispravka skripte i isteka odgode na istom je izdanju prošlo svih osam provjera stvarnih treninga bez korisničkih upisa na poslužitelju. Provjere uključuju intervalni zaključak, redoslijed prijelaza, kvalitetu uvjeta i razloge izostavljanja ranijih treninga. Fizički uređaji i cjelokupan nepovezani E2E paket nisu testirani.

Nakon ponovnog pokretanja poslužitelja provjereno je svih 164 datoteka na svakoj od dviju postojećih adresa te 137 API putanja. Provjere baze i stranih ključeva prošle su prije i nakon aktivacije bez promjene sheme.

Nakon provjere aktivnog izdanja i lokalnih promjena pokreni `py -3.14 backups/GPS-20261213-run-verdict-01/deliver.py rollback` iz korijena projekta. Skripta vraća prethodnu ulaznu stranicu i pet izmijenjenih modula, ponovno pokreće poslužitelj i provjerava prethodne datoteke. Povrat izvora u Gitu zahtijeva zaseban pregled i commit.

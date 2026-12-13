# GPS-20261213-run-patterns-01

Aktivirano 2026-12-13T12:10:32.296869+01:00. Izvor `904a9be51f287615c25d4ad876dad540ac68f93c`. Prethodno izdanje `GPS-20261213-usda-coverage-01`.

## Analiza trčanja

Prikaz razlikuje pojedinačna i uzastopna odstupanja, uspoređuje polovice istog zadatka te povezuje aktivni oporavak i sljedeće brzo ponavljanje. Povijest jednakih rasporeda prikazuje medijane, raspone i dostupnost pojedinih mjera. Praćenje prikazuje ishod i omogućuje ponavljanje provjere. Dodani su privremeni pregled dionica, trajanja obrade, pregled sukoba kod uvoza i kopija poslužiteljskih postavki uz arhivu. Pravila vrijede prema RUN_CONDITIONS.md.

## Provjera i povrat

Prošli su Vite build, Svelte provjera bez pogrešaka i upozorenja, 556 Python testova i ciljane provjere u Chromiumu (74), Firefoxu (38) i WebKitu (38). Prvi prolaz WebKita prekoračio je vrijeme pri odabiru obroka u jednom scenariju. Ponovljeni cijeli skup za WebKit i Firefox prošao je bez izmjena. U produkciji je prošlo osam provjera stvarnih treninga bez spremanja promjena na poslužitelju. U prvom prolazu provjera intervala nije pronašla cilj tempa. Izdvojeno ponavljanje i potom cijeli skup prošli su bez izmjene aplikacije. Širine od 320 do 1.366 px provjerene su u pregledniku. Fizički uređaji nisu testirani.

Nakon ponovnog pokretanja poslužitelja provjereno je svih 164 datoteka na svakoj od dviju postojećih adresa te 137 API putanja. Provjere baze i stranih ključeva prošle su prije i nakon aktivacije bez promjene sheme.

Nakon provjere aktivnog izdanja i lokalnih promjena pokreni `py -3.14 backups/GPS-20261213-run-patterns-01/deliver.py rollback` iz korijena projekta. Skripta vraća prethodnu ulaznu stranicu i šest izmijenjenih modula, ponovno pokreće poslužitelj i provjerava prethodne datoteke. Povrat izvora u Gitu zahtijeva zaseban pregled i commit.

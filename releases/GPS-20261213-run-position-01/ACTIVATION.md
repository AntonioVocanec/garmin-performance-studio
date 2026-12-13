# GPS-20261213-run-position-01

Aktivirano 2026-12-13T14:52:54.321520+01:00. Izvor `eca23744dcd2bd6abdda67c0c8be46b3975b8602`. Prethodno izdanje `GPS-20261213-usda-history-01`.

## Analiza trčanja

Odabir intervalnog zadatka povezuje zaključak i graf. Usporedba aktivnog oporavka na jednakom položaju provjerava i stvarni tempo brze dionice. Kratki zadaci dobivaju zaseban uzorak do 30 s. Dostupnost zajedničkih datuma UH prikazuje koje dnevnike vrijedi dopuniti. Ranija serija podržava zasebnu obnovu plana i pulsa. Za kraća trčanja povijest se učitava postupno uz zadržavanje prethodnog prikaza. Pravila opisuje RUN_CONDITIONS.md.

## Provjera i povrat

Prošli su Vite izgradnja, Svelte provjera bez pogrešaka i upozorenja, 574 Python testa i ciljane provjere u Chromiumu (87), Firefoxu (46) i WebKitu (46). Jedna provjera odabira dionice u WebKitu nije prošla u prvom prolazu. Prošla je u sva tri zasebna ponavljanja. U prvom produkcijskom prolazu privremeno ograničenje Garmina spriječilo je provjeru intervalnog plana i pulsa. Nakon isteka odgode svih devet produkcijskih scenarija provjerilo je stvarne treninge bez korisničkih upisa na poslužitelju. Usporedivi parovi oporavaka i kratki intervali s dovoljnim uzorkom provjereni su simulacijama. Fizički uređaji i cjelokupan nepovezani E2E paket nisu testirani.

Nakon ponovnog pokretanja poslužitelja provjereno je svih 164 datoteka na svakoj od dviju postojećih adresa te 137 API putanja. Provjere baze i stranih ključeva prošle su prije i nakon aktivacije bez promjene sheme.

Nakon provjere aktivnog izdanja i lokalnih promjena pokreni `py -3.14 backups/GPS-20261213-run-position-01/deliver.py rollback` iz korijena projekta. Skripta vraća prethodnu ulaznu stranicu i pet izmijenjenih modula, ponovno pokreće poslužitelj i provjerava prethodne datoteke. Povrat izvora u Gitu zahtijeva zaseban pregled i commit.

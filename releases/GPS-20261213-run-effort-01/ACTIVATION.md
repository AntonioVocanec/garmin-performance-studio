# GPS-20261213-run-effort-01

Aktivirano 2026-12-13T15:21:11.974071+01:00. Izvor `58cfd446a0a0146780bddd6b729d871962c34a53`. Prethodno izdanje `GPS-20261213-overview-v13-01`.

## Analiza trčanja

Zaključak i pojedinačna ponavljanja prikazuju prethodni rad i odvojeno trajanje aktivnog oporavka i odmora. Usporedba prijelaza daje razloge za izostavljanje na svakom položaju, broj različitih treninga i zasebne usporedbe na 30 i 60 sekundi. Prikaz dostupnosti tragova mjeri vrijeme do grafa, uporabu ranijih podataka i ograničenja dohvata. Ispravljen je gubitak klika pri skoku stranice u WebKitu. Pravila opisuje RUN_CONDITIONS.md.

## Provjera i povrat

Prošli su Vite izgradnja, Svelte provjera bez pogrešaka i upozorenja, 579 Python testova i 89 ciljanih provjera u Chromiumu. Na istom kodu Analize prije uključivanja Pregleda V1.3 prošlo je i po 48 provjera u Firefoxu i WebKitu. Nakon uključivanja Pregleda V1.3 prošlo je svih 15 ponavljanja pet odabranih scenarija u WebKitu. Prvi prolaz nije dočekao odgovor ručne obnove spremljenog para tijekom ponovnog učitavanja treninga. U sljedećem prolazu svih devet produkcijskih scenarija provjerilo je stvarne treninge bez korisničkih upisa na poslužitelju. Usporedivi parovi istog rasporeda i prijelaz preko granice od minute provjereni su simulacijama. Fizički uređaji i cjelokupan nepovezani E2E paket nisu testirani.

Nakon ponovnog pokretanja poslužitelja provjereno je svih 164 datoteka na svakoj od dviju postojećih adresa te 137 API putanja. Provjere baze i stranih ključeva prošle su prije i nakon aktivacije bez promjene sheme.

Nakon provjere aktivnog izdanja i lokalnih promjena pokreni `py -3.14 backups/GPS-20261213-run-effort-01/deliver.py rollback` iz korijena projekta. Skripta vraća prethodnu ulaznu stranicu i izmijenjeni modul, ponovno pokreće poslužitelj i provjerava prethodne datoteke. Povrat izvora u Gitu zahtijeva zaseban pregled i commit.

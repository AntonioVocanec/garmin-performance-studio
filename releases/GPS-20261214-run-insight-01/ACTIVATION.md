# GPS-20261214-run-insight-01

Aktivirano 2026-12-14T00:25:51.625024+01:00. Izvor `5faa8e1e86fe9aea5c9d8afc7849a82008e6bf66`. Prethodno izdanje `GPS-20261214-food-label-v2-01`.

## Analiza trčanja

Zaključak povezuje izvedbu s opterećenjem prije starta, dnevnicima prehrane, oporavkom i dostupnim uvjetima. Prikazuje razliku početnog pulsa, vrijednosti na kontrolnoj točki i promjene unutar istih dionica. Provjera stabilnosti obuhvaća polovice treninga, sličan prethodni rad i pojedinačna izostavljanja. Pri osvježavanju istog protokola izbor dionice ostaje sačuvan. Učitavanje bilježi i prekide i neuspjele pokušaje. Pravila opisuje RUN_CONDITIONS.md.

## Provjera i povrat

S uključenim promjenama kataloga prošli su izgradnja, Svelte provjera bez pogrešaka i upozorenja, 601 Python test i 66 ciljanih scenarija u Chromiumu. Vite upozorava na veličinu paketa. Na istom kodu Analize prije uključivanja kataloga prošle su 42 provjere u WebKitu i 42 u Firefoxu. U proširenom prolazu u Chromiumu prošao je 81 od 88 scenarija. Svih sedam neuspjeha vezano je uz stari Pregled i ponovljeno na prethodnom izdanju. Sve provjere trenutnog prijelaza iz kalendara i Tijeka dana te očuvanja odabira i prekida dohvata prošle su u tri ponavljanja. U prvom prolazu privremeno ograničenje izvora spriječilo je automatsku provjeru para. U drugom je svih deset scenarija provjerilo stvarne treninge na produkciji bez korisničkih upisa. Nisu provjereni fizički uređaji i cjelokupan nepovezani E2E paket.

Nakon ponovnog pokretanja poslužitelja provjereno je svih 164 datoteka na svakoj od dviju postojećih adresa te 139 API putanja. Provjere baze i stranih ključeva prošle su prije i nakon aktivacije bez promjene sheme.

Nakon provjere aktivnog izdanja i lokalnih promjena pokreni `py -3.14 backups/GPS-20261214-run-insight-01/deliver.py rollback` iz korijena projekta. Skripta vraća prethodnu ulaznu stranicu i tri izmijenjena modula, ponovno pokreće poslužitelj i provjerava prethodne datoteke. Povrat izvora u Gitu zahtijeva zaseban pregled i commit.

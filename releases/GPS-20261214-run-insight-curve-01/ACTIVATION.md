# GPS-20261214-run-insight-curve-01

## Analiza trčanja i Moja izvedba

- Lokalna arhiva popunjava se u pozadini za 90, 180 ili 365 dana. Stanje, pauza i odgoda ostaju zapisani nakon restarta. Razmak između pokušaja iznosi najmanje 20 sekundi. Nakon ograničenja Garmina slijedi odgoda od najmanje 15 minuta.
- Redovite SQLite kopije dobivaju prateći arhiv `.run-data.zip` s mjerenjima, unosima tijekom treninga i spremljenim procjenama kad postoje. Za ručnu obnovu uz odgovarajuću bazu izdvoji provjerene zapise u njezinu mapu s nastavkom `-run-data`. Stanje pozadinske obrade ne prenosi se u kopiju.
- Osobna krivulja koristi dnevne medijane uz filtre duljine, trajanja, uspona i vjetra. Najmanje tri ranija datuma potrebna su za osobno tumačenje odstupanja. Ponavljajuće usporedbe zahtijevaju barem tri datuma u obje skupine.
- Osobni profil prikazuje pomak tempa, pulsa i dostupnih mjerenja dinamike. Kod intervala se uspoređuje jedan protokol i radne dionice istog zadatka.
- Očekivanje se može spremiti unaprijed za određenu verziju budućeg plana. Procjena iz osobne povijesti prikazana je uz vremensku prognozu. Provjera ostvarenja izdvaja promjene plana i nejednoznačne treninge.

## Provjera i aktivacija

- Izvorni commit `fad1d8adcb1e24cf4d0b8ed279e1612aba17b2b0`. Obnovljena je usluga i provjereni su lokalni i Tailscale pristup te integritet baze. Nema promjene sheme.
- Python je prošao 667 testova. Svelte provjera prošla je bez pogrešaka i upozorenja. Produkcijski build provjeren je prema SHA-256 sažecima testiranih datoteka.
- Ciljani Playwright scenariji prošli su u Chromiumu (95), Firefoxu (54) i WebKitu (54). Dvije provjere u WebKitu istekle su u skupnom izvođenju i prošle u zasebnim ponavljanjima. Puni paket pregledničkih testova i fizički telefoni nisu testirani.
- Produkcijski pregled obuhvaća 16 scenarija s pristupom putem GET zahtjeva. Scenariji za intervalni cilj i prijelaz na posljednji trening prošli su pri zasebnom ponavljanju nakon isteka vremena u skupnom izvođenju. Pregled nije mijenjao prehrambeni dnevnik. Pozadinsko popunjavanje uključeno je zasebno nakon aktivacije.

## Povrat

Nakon provjere zadnjeg aktivnog izdanja i lokalnih promjena pauziraj popunjavanje i pokreni `py -3.14 backups/GPS-20261214-run-insight-curve-01/deliver.py rollback` iz korijena projekta. Skripta vraća prethodnu ulaznu stranicu i prethodne verzije izmijenjenih modula te ponovno pokreće poslužitelj. Novi moduli ostaju izvan uporabe. Lokalni zapisi ostaju sačuvani. Povrat izvora u Gitu zahtijeva zaseban pregled i commit.

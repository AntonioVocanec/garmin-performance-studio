# GPS-20261215-run-execution-01

## Analiza trčanja i Moja izvedba

- Analiza razlikuje planirani lakši blok i ponovljeni zaostatak za ciljem unutar istog bloka. Usporedba koristi pune kilometre i izdvaja stanke. Za intervale se prikazuju tempo, dinamika rada, usporediva ponavljanja i pad pulsa tijekom oporavka.
- Završni lakši korak ponovljenog obrasca više se ne ubraja u brze dionice. Pad pulsa računa se samo ako postoje uzorci unutar provjerene granice odmora. Trajanje na satu može se razlikovati od raspona vremenskih oznaka.
- Dnevnici i unos tijekom treninga dostupni su iz zaključka. Analiza uspoređuje neovisne parove i prikazuje ograničenja podataka. Pregled po kilogramu na zahtjev koristi zadnje Garminovo vaganje do dana unosa, najviše šest dana ranije.
- Automatsko spremanje procjena je po izboru korisnika i početno isključeno. Točnost se provjerava zasebno po namjeni treninga. Aktivno otvoreno trčanje ima prednost prije sljedećeg pozadinskog dohvata.
- Nadograđena je postojeća lokalna arhiva. Razlikuju se pokrivenost kilometara, pulsa, snage, vjetra, intervala i potvrđenih unosa. Automatsko popunjavanje nadopunjava ranije spremljene intervale.

## Provjera i aktivacija

Izvorni commit `f1bad33b8294c1695f6da2b5831bc1b7b1d229c7`. Obnovljena je usluga. Lokalno i preko Tailscalea provjerene su sve aktivne datoteke i prethodni resursi. Integritet baze je uredan i shema je nepromijenjena.

Python je prošao 676 testova. Svelte provjera prošla je bez pogrešaka i upozorenja. Produkcijski build provjeren je prema SHA-256 sažecima. Prošao je 201 ciljani Playwright scenarij, 193 u prvom prolazu. Nakon dorade simuliranih odgovora, upravljanja fokusom i ponavljanja prošli su i ostali. U produkciji je provjereno 17 scenarija s pristupom putem GET zahtjeva. Šesnaest je prošlo u prvom izvođenju. Provjera prikaza ranijih dnevnika prošla je pri zasebnom ponavljanju nakon isteka čekanja. Fizički telefoni nisu testirani.

Širi preglednički paket prekinut je nakon što je filtar obuhvatio i nepovezane dijelove aplikacije. Padovi u području navigacije, obnove sesije, osvježavanja i dnevnika reproducirani su i na prethodnom izdanju. Potpuni preglednički paket nije potvrđen.

## Povrat

Nakon provjere aktivne verzije i lokalnih promjena pauziraj popunjavanje i pokreni `py -3.14 backups/GPS-20261215-run-execution-01/deliver.py rollback` iz korijena projekta. Skripta vraća prethodnu ulaznu stranicu i prethodne verzije izmijenjenih modula te ponovno pokreće poslužitelj. Novi modul ostaje izvan uporabe. Lokalni zapisi ostaju sačuvani. Povrat izvora u Gitu zahtijeva zaseban pregled i commit.

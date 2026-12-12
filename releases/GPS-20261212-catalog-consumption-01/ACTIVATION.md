# GPS-20261212-catalog-consumption-01

Izdanje je aktivirano i provjereno 2026-12-12T19:45:35.082899+01:00. Aplikacijski commit je `fae63fab2d604e782ca395fd2dbd1d6d673bd0f7`. Prethodno izdanje je `GPS-20261212-consumption-shopping-01` s Git polazištem `7f100e8c2afdaaf6b3190e8485fc2448a4791f2b`.

## Katalog i Potrošnja

Pretraga koristi učitani katalog, uključujući nazive, brend i barkod kad su dostupni. Dopuni otvara prijem s odabranom namirnicom i fokusom na količini. Naziv otvara pojedinosti, a Uredi deklaraciju otvara obrazac. Upit ostaje nakon spremanja.

U Potrošnji se namirnice za kupovinu biraju iz izvještaja za 30 dana. Zadnji tako izrađeni popis otvara se ispod izvještaja i vezan je uz karticu preglednika i završni datum razdoblja. Stare poveznice vode na Potrošnju. Uklonjen je zaseban izbornik s praznim popisima i izračunom manjkova. Postojeći podaci su sačuvani.

## Provjera isporuke

- U izdvojenom okruženju prošao je 21 backend test i 82 provjere u preglednicima, 60 u Chromiumu i 22 u Firefoxu. Obuhvaćeni su pretraga 94 namirnice, dugi nazivi, dopuna zalihe, odustajanje i spremanje deklaracije, odabir datuma, izrada popisa, primitak i ponovni dohvat nakon prekida.
- Svelte i TypeScript prošli su bez pogrešaka i upozorenja. Dvije standardne produkcijske izgradnje podudaraju se po SHA-256 za svih 159 datoteka. Vite i dalje javlja upozorenje o veličini paketa ECharts.
- Preko lokalne i Tailscale adrese provjereni su dostupnost poslužitelja, sve datoteke izdanja te 34 datoteka prethodne verzije. Ranije otvorena kartica zadržala je upit za recepte i naknadno učitala Potrošnju. Aktivacija je izvršena zamjenom ulaznog HTML-a bez restarta poslužitelja.
- Chromium je na obje adrese provjerio Zalihe, Katalog, Potrošnju i staru poveznicu za kupovinu. Na širinama 320, 390, 862 i 1366 px provjereni su prikazi, otvaranje i zatvaranje prijema i uređivanja deklaracije. U provjerenim tokovima nije bilo pogrešaka ni upisa u Prehranu. Fizički uređaji nisu testirani.
- Aktivna baza i kopija prošle su provjere integriteta i stranih ključeva. Verzija sheme ostala je 21, a sadržaj svih 49 tablica nepromijenjen.

## Povrat

Privatna mapa `backups/GPS-20261212-catalog-consumption-01/` sadrži prethodni izvor, HTML, manifest, kopiju baze te arhive prije i nakon aktivacije. Dok je ovo izdanje aktivno, iz produkcijske mape pokreni `py -3.14 backups/GPS-20261212-catalog-consumption-01/deploy.py rollback` za povrat prethodnog HTML-a i provjeru obje adrese. Povrat zadržava bazu i naknadne unose. Git se usklađuje zasebnim povratnim commitom nakon pregleda promjena.

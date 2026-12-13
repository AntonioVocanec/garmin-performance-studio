# GPS-20261213-catalog-refill-01

Izdanje je aktivirano i provjereno 2026-12-13T07:59:05.465274+01:00. Aplikacijski commit je `e0542704bb38c28ae2ee4acee2077a15902e68fc`. Prethodno izdanje je `GPS-20261213-daily-fiber-01` s Git polazištem `b2f0c6b705dc7659e61eed826487fcb6e805bfac`.

## Katalog i zalihe

Za primitak namirnice u Katalogu odaberi „Dopuni” uz proizvod. Obrazac otvara količinu za odabranu namirnicu i zadržava lokaciju, datum i cijenu. Uklonjena je zasebna tipka „Zaprimi namirnicu”.

U odjeljku „Moj dan” preko „Dodaj unos” može se spremiti nova namirnica ručno ili uz pretraživanje USDA. Ostaje i skeniranje barkoda. Kad rezultat skeniranja stigne prije nedavnih unosa, zadnja količina može popuniti još netaknuto polje. Ručno unesena količina ostaje sačuvana.

## Provjera isporuke

- U privremenim bazama prošlo je 126 testova za prehranu i 17 za dodatke. Svelte i TypeScript prošli su bez pogrešaka i upozorenja.
- Prošlo je 146 scenarija u Chromiumu, 46 u Firefoxu i 21 u WebKitu. Obuhvaćeni su prvi unos, pretraga, uređivanje deklaracije, dopuna, barkod, recepti, dodaci i povijest. Testovi koji otvaraju obrazac iz dnevnika ponovljeni su uz provjeru vidljivosti i aktivaciju tipke tipkovnicom. WebKit je provjeren uz isključen service worker kako bi se koristili simulirani mrežni odgovori.
- Dvije uzastopne produkcijske izgradnje uz postavku RAYON_NUM_THREADS=1 daju isti SHA-256 za svaku datoteku. Broj provjerenih datoteka iznosi 161. Vite i dalje javlja upozorenje o veličini paketa ECharts.
- Preko lokalne i Tailscale adrese potvrđena je dostupnost svih datoteka novog izdanja i 40 datoteka prethodnog izdanja. Ranije otvorena kartica nastavila je raditi. Poslužitelj se nije ponovno pokretao.
- Chromium je na obje adrese provjerio staru poveznicu za zalihe, filtre, Katalog i Povijest na širinama 320, 390, 862 i 1366 px te otvaranje i zatvaranje obrasca u dnevniku, deklaracije i dopune. Provjera je prošla bez pogrešaka i upisa u Prehranu. Fizički uređaji nisu testirani.
- Aktivna baza i kopija prošle su provjere integriteta i stranih ključeva. Verzija sheme ostala je 21, a sadržaj svih 49 tablica nepromijenjen.

## Povrat

Privatna mapa `backups/GPS-20261213-catalog-refill-01/` sadrži prethodni izvor, HTML, manifest, kopiju baze te arhive prije i nakon aktivacije. Dok je ovo izdanje aktivno, iz produkcijske mape pokreni `py -3.14 backups/GPS-20261213-catalog-refill-01/deploy.py rollback` za povrat prethodnog HTML-a i provjeru obje adrese. Povrat zadržava bazu i naknadne unose. Git se usklađuje zasebnim povratnim commitom nakon pregleda promjena.

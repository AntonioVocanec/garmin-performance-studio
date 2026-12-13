# GPS-20261213-unified-catalog-01

Izdanje je aktivirano i provjereno 2026-12-13T05:10:32.366516+01:00. Aplikacijski commit je `af412bd5c23638c7bdb9821eb240546a030800d1`. Prethodno izdanje je `GPS-20261212-stock-catalog-01` s Git polazištem `1943c74e3f3f02b619546c7dd1fb4483244eaa05`.

## Katalog i zalihe

Katalog u Prehrani objedinjuje pregled i dopunu zaliha. Izravna poveznica na nekadašnje stanje zaliha otvara Namirnice u Katalogu. Dodaci prehrani i Povijest dostupni su iz istog izbornika.

Namirnice se prikazuju jednom po proizvodu. Prikaz razlikuje fizičku i raspoloživu količinu. Filtri izdvajaju namirnice na stanju i one ispod zadanog minimuma. Pojedini primici zadržavaju lokacije, datume, otpis, premještanje i ispravak količine. Ako se stanje ne učita, korisnik može pretraživati namirnice i ponoviti dohvat. Zadržane su deklaracije, fotografije, praćenje i dopuna dodataka.

## Provjera isporuke

- U privremenim bazama prošlo je svih 140 testova za prehranu i dodatke. Svelte i TypeScript prošli su bez pogrešaka i upozorenja.
- Prošlo je svih 105 scenarija u Chromiumu, 43 ciljane provjere u Firefoxu i 18 provjera u WebKitu. Obuhvaćeni su unos i dopuna obiju vrsta proizvoda, deklaracije, pregled na mobitelu, kamera, premještanje, otpis i poništavanje.
- Dvije uzastopne produkcijske izgradnje uz postavku RAYON_NUM_THREADS=1 dale su identične rezultate za svaku od 161 datoteke prema provjeri SHA-256. Vite i dalje javlja upozorenje o veličini paketa ECharts.
- Preko lokalne i Tailscale adrese potvrđena je dostupnost svih datoteka novog izdanja i 45 datoteka prethodnog izdanja. Ranije otvorena kartica nastavila je raditi. Poslužitelj se nije ponovno pokretao.
- Chromium je na obje adrese provjerio staru poveznicu za zalihe, filtre, Katalog i Povijest na širinama 320, 390, 862 i 1366 px te otvaranje i zatvaranje prijema, deklaracije i dopune. Nije bilo pogrešaka ni upisa u Prehranu. Fizički uređaji nisu testirani.
- Aktivna baza i kopija prošle su provjere integriteta i stranih ključeva. Verzija sheme ostala je 21, a sadržaj svih 49 tablica nepromijenjen.

## Povrat

Privatna mapa `backups/GPS-20261213-unified-catalog-01/` sadrži prethodni izvor, HTML, manifest, kopiju baze te arhive prije i nakon aktivacije. Dok je ovo izdanje aktivno, iz produkcijske mape pokreni `py -3.14 backups/GPS-20261213-unified-catalog-01/deploy.py rollback` za povrat prethodnog HTML-a i provjeru obje adrese. Povrat zadržava bazu i naknadne unose. Git se usklađuje zasebnim povratnim commitom nakon pregleda promjena.

# GPS-20261212-stock-catalog-01

Izdanje je aktivirano i provjereno 2026-12-12T21:23:46.506203+01:00. Aplikacijski commit je `ae6ce29203c05c7a2af91a2168d62a53d117e959`. Prethodno izdanje je `GPS-20261212-run-carbs-01` s Git polazištem `2ace9ac706539ded71484383d87a785c35d27583`.

## Stanje zaliha i Katalog

Stanje zaliha prikazuje količine namirnica i dodataka, deklaracije dodataka i fotografije. Za zaprimljene namirnice ostaju premještanje, otpis i smanjenje stanja. Prijem i dopuna u Zalihama premješteni su u Katalog. U njemu korisnik odabire Namirnice ili Dodatke prehrani. Dodaci se mogu pretražiti po nazivu, brendu i sastojcima.

Pri zatvaranju prozora fokus se vraća na tipku koja ga je otvorila i u WebKitu. Glavno osvježavanje uključuje dodatke. Pogreška dopune ostaje u dijalogu. Povijest grupira promjene po operaciji i izostavlja ponovljeno poništavanje. Za obračun i spremanje koriste se postojeći servisi.

## Provjera isporuke

- U privremenim bazama prošlo je svih 140 testova za prehranu i dodatke. Svelte i TypeScript prošli su bez pogrešaka i upozorenja.
- Nakon uključivanja prethodnog izdanja u završni paket prošla su sva 104 scenarija u Chromiumu, 42 ciljane provjere u Firefoxu i 11 provjera u WebKitu. Obuhvaćeni su unos i dopuna obiju vrsta proizvoda, deklaracije, pregled na mobitelu, kamera, premještanje, otpis i poništavanje.
- Dvije uzastopne produkcijske izgradnje uz postavku RAYON_NUM_THREADS=1 podudaraju se po SHA-256 za svih 165 datoteka. Vite i dalje javlja upozorenje o veličini paketa ECharts.
- Preko lokalne i Tailscale adrese potvrđena je dostupnost svih datoteka novog izdanja i 41 datoteka prethodnog izdanja. Ranije otvorena kartica nastavila je raditi. Poslužitelj se nije ponovno pokretao.
- Chromium je na obje adrese provjerio Stanje zaliha, dva dijela Kataloga i Povijest na širinama 320, 390, 862 i 1366 px te otvaranje i zatvaranje prijema, deklaracije i dopune. Nije bilo pogrešaka ni upisa u Prehranu. Fizički uređaji nisu testirani.
- Aktivna baza i kopija prošle su provjere integriteta i stranih ključeva. Verzija sheme ostala je 21, a sadržaj svih 49 tablica nepromijenjen.

## Povrat

Privatna mapa `backups/GPS-20261212-stock-catalog-01/` sadrži prethodni izvor, HTML, manifest, kopiju baze te arhive prije i nakon aktivacije. Dok je ovo izdanje aktivno, iz produkcijske mape pokreni `py -3.14 backups/GPS-20261212-stock-catalog-01/deploy.py rollback` za povrat prethodnog HTML-a i provjeru obje adrese. Povrat zadržava bazu i naknadne unose. Git se usklađuje zasebnim povratnim commitom nakon pregleda promjena.

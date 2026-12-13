# GPS-20261213-stock-tabs-01

Izdanje je aktivirano i provjereno 2026-12-13T09:02:24.893502+01:00. Aplikacijski commit je `8aee6ddf5e3b284c157c3fb2fa12eac5ee51ef81`. Prethodno izdanje je `GPS-20261213-nutrition-macros-01` s Git polazištem `be25a61c08dccf4255a5ccf5b2c572591d0fafcd`.

## Zalihe

Izbornik na mobilnim zaslonima u jednom redu prikazuje „Namirnice”, „Dodaci”, „Potrošnja” i „Povijest”. Skraćeni naziv odnosi se samo na navigaciju unutar Zaliha. Ispod naslova Potrošnje i Povijesti nalaze se kratke upute. Opis razdoblja i kupovine dostupan je i kada nema potrošnje. API, obračun i shema baze ostaju isti.

## Provjera isporuke

- U privremenim bazama prošlo je 127 testova za prehranu i 17 za dodatke. Svelte i TypeScript prošli su bez pogrešaka i upozorenja.
- Prošla su 24 scenarija u Chromiumu, 6 u Firefoxu i 6 u WebKitu. Testovi obuhvaćaju raspored, odabir tipkovnicom i opise. WebKit je za simulirane odgovore radio bez service workera.
- SHA-256 svake datoteke produkcijskog izdanja odgovara testiranoj verziji. Vite i dalje javlja upozorenje o veličini paketa ECharts.
- Preko lokalne i Tailscale adrese potvrđena je dostupnost svih datoteka novog izdanja i 42 datoteka prethodnog izdanja. Ranije otvorena kartica nastavila je raditi. Poslužitelj se nije ponovno pokretao.
- Na obje adrese Chromium je provjerio prikaz u jednom redu, opise Potrošnje i Povijesti, otvaranje dodataka, povratak kroz povijest preglednika i odabir namirnica za kupovinu. Navigacija je provjerena na širinama 320, 360, 380, 390, 862 i 1366 px. Provjera je prošla bez pogrešaka i upisa u Prehranu. Fizički uređaji nisu testirani.
- Aktivna baza i kopija prošle su provjere integriteta i stranih ključeva. Verzija sheme ostala je 21, a sadržaj svih 49 tablica nepromijenjen.

## Povrat

Privatna mapa `backups/GPS-20261213-stock-tabs-01/` sadrži prethodni izvor, HTML, manifest, kopiju baze te arhive prije i nakon aktivacije. Dok je ovo izdanje aktivno, iz produkcijske mape pokreni `py -3.14 backups/GPS-20261213-stock-tabs-01/deploy.py rollback` za povrat prethodnog HTML-a i provjeru obje adrese. Povrat zadržava bazu i naknadne unose. Git se usklađuje zasebnim povratnim commitom nakon pregleda promjena.

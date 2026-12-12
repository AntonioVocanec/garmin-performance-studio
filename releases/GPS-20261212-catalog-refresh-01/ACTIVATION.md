# GPS-20261212-catalog-refresh-01

Izdanje je aktivirano i provjereno 2026-12-12T20:52:25.729947+01:00. Aplikacijski commit je `a2699e638e75d738aabb5ec7e2fb34e773d2227f`. Prethodno izdanje je `GPS-20261212-run-analysis-03` s Git polazištem `8f43363e307094aab7a5656f3a6ad64c46caf319`.

## Katalog namirnica

Iz zaglavlja Kataloga uklonjena je tipka „Osvježi prehranu”. Glavna tipka „Osvježi podatke” ostala je dostupna. Izmjena obuhvaća uvjet prikaza u Katalogu i test navigacije.

## Provjera isporuke

- Na konačnoj verziji prošlo je po devet provjera u Chromiumu i Firefoxu u izoliranom okruženju. Obuhvaćeni su pretraga, uređivanje deklaracije, dopuna zaliha i navigacija. Svelte i TypeScript prošli su bez pogrešaka i upozorenja.
- Nakon različitih naziva datoteka u prvoj usporedbi dvije uzastopne produkcijske izgradnje podudaraju se po SHA-256 za svih 165 datoteka. Testovi su ponovljeni na tom paketu. Vite i dalje javlja upozorenje o veličini paketa ECharts.
- Preko lokalne i Tailscale adrese potvrđena je dostupnost svih datoteka novog izdanja i 39 datoteka prethodnog izdanja. Ranije otvorena kartica nastavila je raditi. Poslužitelj se nije ponovno pokretao.
- Chromium je na obje adrese provjerio Katalog na širinama 320, 390, 862 i 1366 px, vidljivost glavne tipke, uklanjanje lokalne tipke te otvaranje i zatvaranje prijema i deklaracije. Nije bilo pogrešaka ni upisa u Prehranu. Fizički uređaji nisu testirani.
- Aktivna baza i kopija prošle su provjere integriteta i stranih ključeva. Verzija sheme ostala je 21, a sadržaj svih 49 tablica nepromijenjen.

## Povrat

Privatna mapa `backups/GPS-20261212-catalog-refresh-01/` sadrži prethodni izvor, HTML, manifest, kopiju baze te arhive prije i nakon aktivacije. Dok je ovo izdanje aktivno, iz produkcijske mape pokreni `py -3.14 backups/GPS-20261212-catalog-refresh-01/deploy.py rollback` za povrat prethodnog HTML-a i provjeru obje adrese. Povrat zadržava bazu i naknadne unose. Git se usklađuje zasebnim povratnim commitom nakon pregleda promjena.

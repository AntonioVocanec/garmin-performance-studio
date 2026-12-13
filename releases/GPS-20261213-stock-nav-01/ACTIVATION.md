# GPS-20261213-stock-nav-01

Izdanje je aktivirano i provjereno 2026-12-13T08:49:09.274441+01:00. Aplikacijski commit je `0bcfe807b562879369467c920c62f509e7584ae3`. Prethodno izdanje je `GPS-20261213-supplement-entry-01` s Git polazištem `bcbc99ffbb8b6e116e1cf8c4892dbe1d01089d25`.

## Prehrana

Glavna navigacija ima četiri stavke „Moj dan”, „Trendovi”, „Recepti” i „Zalihe”. U „Receptima” se bira između „Moji recepti” i „AI recepti”. U „Zalihama” su „Namirnice”, „Dodaci prehrani”, „Potrošnja” i „Povijest”. Na zaslonima užim od 380 px te se četiri stavke prikazuju u dva reda.

„Potrošnja” zadržava izvještaj za 30 dana i izradu popisa za kupovinu. Postojeće poveznice uključujući #nutrition-consumption, #nutrition-shopping i #nutrition-planner i dalje otvaraju izvještaj. API i shema baze ostaju isti.

## Provjera isporuke

- U privremenim bazama prošlo je 126 testova za prehranu i 17 za dodatke. Svelte i TypeScript prošli su bez pogrešaka i upozorenja.
- Prošlo je 116 scenarija u Chromiumu, 10 u Firefoxu i 10 u WebKitu. Ponovljene su sve provjere u Chromiumu nakon usklađivanja broja poveznica i provjere da primljene namirnice ne ulaze u izvještaj samo zbog primitka. WebKit je za simulirane odgovore radio bez service workera.
- Dvije uzastopne produkcijske izgradnje uz postavku RAYON_NUM_THREADS=1 daju isti SHA-256 za svaku datoteku. Broj provjerenih datoteka iznosi 163. Vite i dalje javlja upozorenje o veličini paketa ECharts.
- Preko lokalne i Tailscale adrese potvrđena je dostupnost svih datoteka novog izdanja i 41 datoteka prethodnog izdanja. Ranije otvorena kartica nastavila je raditi. Poslužitelj se nije ponovno pokretao.
- Na obje adrese Chromium je provjerio pristup Potrošnji kroz Zalihe, oba odjeljka Recepata, povratak kroz povijest preglednika i odabir namirnica za kupovinu. Navigacija je provjerena na širinama 320, 360, 380, 390, 862 i 1366 px. Provjera je prošla bez pogrešaka i upisa u Prehranu. Fizički uređaji nisu testirani.
- Aktivna baza i kopija prošle su provjere integriteta i stranih ključeva. Verzija sheme ostala je 21, a sadržaj svih 49 tablica nepromijenjen.

## Povrat

Privatna mapa `backups/GPS-20261213-stock-nav-01/` sadrži prethodni izvor, HTML, manifest, kopiju baze te arhive prije i nakon aktivacije. Dok je ovo izdanje aktivno, iz produkcijske mape pokreni `py -3.14 backups/GPS-20261213-stock-nav-01/deploy.py rollback` za povrat prethodnog HTML-a i provjeru obje adrese. Povrat zadržava bazu i naknadne unose. Git se usklađuje zasebnim povratnim commitom nakon pregleda promjena.

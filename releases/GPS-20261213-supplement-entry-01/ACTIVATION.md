# GPS-20261213-supplement-entry-01

Izdanje je aktivirano i provjereno 2026-12-13T08:31:26.869822+01:00. Aplikacijski commit je `222154389593319d002a96fef3a65103413a1d94`. Prethodno izdanje je `GPS-20261213-run-sections-01` s Git polazištem `ddb593ef1c783e9ec862b1996ed11a2dbd8a07be`.

## Dodavanje suplementa uz obrok

U odjeljku „Moj dan” otvori „Dodaci prehrani” uz obrok i odaberi „Dodaj suplement”. Novi proizvod možeš unijeti ručno ili preko fotografija. Spremanje proizvoda otvara odabir doze za isti obrok. Prikazana količina odgovara jednoj deklariranoj porciji i može se promijeniti. Tek „Evidentiraj dozu” bilježi unos i primjenjuje postojeća pravila za zalihu.

Iz Kataloga su uklonjene tipke za kreiranje suplementa. Zadržani su pregled fotografija, pretraga, uređivanje deklaracije i upravljanje zalihama. Nema promjena API-ja ni sheme baze.

## Provjera isporuke

- U privremenim bazama prošlo je 126 testova za prehranu i 17 za dodatke. Svelte i TypeScript prošli su bez pogrešaka i upozorenja.
- Prošlo je 148 scenarija u Chromiumu, 27 u Firefoxu i 18 u WebKitu. Chromium i Firefox provjerili su simuliranu kameru. WebKit na Windowsu nema MediaStream pa je ondje provjeren prijelaz na galeriju. U WebKitu je isključen service worker radi korištenja simuliranih mrežnih odgovora.
- Dvije uzastopne produkcijske izgradnje uz postavku RAYON_NUM_THREADS=1 daju isti SHA-256 za svaku datoteku. Broj provjerenih datoteka iznosi 163. Vite i dalje javlja upozorenje o veličini paketa ECharts.
- Preko lokalne i Tailscale adrese potvrđena je dostupnost svih datoteka novog izdanja i 41 datoteka prethodnog izdanja. Ranije otvorena kartica nastavila je raditi. Poslužitelj se nije ponovno pokretao.
- Chromium je na obje adrese provjerio staru poveznicu za zalihe, filtre, Katalog i Povijest na širinama 320, 390, 862 i 1366 px te otvaranje i zatvaranje ručnog i fotografskog unosa u dnevniku, uređivanje postojeće deklaracije i prikaz dopune. Provjera je prošla bez pogrešaka i upisa u Prehranu. Fizički uređaji nisu testirani.
- Aktivna baza i kopija prošle su provjere integriteta i stranih ključeva. Verzija sheme ostala je 21, a sadržaj svih 49 tablica nepromijenjen.

## Povrat

Privatna mapa `backups/GPS-20261213-supplement-entry-01/` sadrži prethodni izvor, HTML, manifest, kopiju baze te arhive prije i nakon aktivacije. Dok je ovo izdanje aktivno, iz produkcijske mape pokreni `py -3.14 backups/GPS-20261213-supplement-entry-01/deploy.py rollback` za povrat prethodnog HTML-a i provjeru obje adrese. Povrat zadržava bazu i naknadne unose. Git se usklađuje zasebnim povratnim commitom nakon pregleda promjena.

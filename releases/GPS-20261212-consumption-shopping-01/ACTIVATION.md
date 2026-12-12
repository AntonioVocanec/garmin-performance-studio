# GPS-20261212-consumption-shopping-01

Izdanje je aktivirano i provjereno 2026-12-12T19:27:23.997293+01:00. Aplikacijski commit je `7c518715ec2e853839d4aafeb16024739c1b7205`. Prethodno izdanje je `GPS-20261212-nutrition-chart-title-01` s Git polazištem `4bdf554984a24a8a7f5c9243e2338f722db1a944`.

## Prehrana → Potrošnja

Popisi za kupovinu otvaraju se iznad potrošnje u posljednjih 30 dana. Nakon izrade popisa fokus prelazi na novi popis. Ostaju dostupni ručni unos, izračun manjkova, uređivanje stavki i potvrda primitka. U Zalihama ostaju Stanje zaliha, Katalog i Povijest. Stara poveznica `#nutrition-shopping` otvara popise u Potrošnji.

## Provjera isporuke

- Izdvojene baze i sintetički podaci korišteni su za 13 backend testova i 48 Playwright provjera, 39 u Chromiumu i 9 u Firefoxu. Obuhvaćeni su promjena datuma, izrada i uređivanje popisa, potvrda primitka, ponovno učitavanje bez ponovnog spremanja te pristup popisima pri nedostupnom izvještaju.
- Svelte i TypeScript provjere završene su bez pogrešaka i upozorenja. Dva produkcijska builda podudaraju se po SHA-256 za svih 159 datoteka. Vite i dalje javlja upozorenje o veličini paketa ECharts.
- Lokalna i Tailscale adresa prošle su provjeru dostupnosti, svih 159 datoteka izdanja i 34 resursa prethodne verzije. Ranije otvoren tab zadržao je pretragu i naknadno učitao Potrošnju. Aktivacija je izvršena zamjenom ulaznog HTML-a bez restarta poslužitelja.
- Chromium na obje adrese provjerio je Zalihe, Potrošnju i popise na širinama 320, 390, 862 i 1366 px, zadržavanje odabira pri sklapanju te staru poveznicu nakon ponovnog učitavanja. U provjerenim tokovima nije bilo pogrešaka ni upisa u Prehranu. Fizički uređaji nisu testirani.
- Aktivna baza i kopija prošle su provjere integriteta i stranih ključeva. Verzija sheme ostala je 21, a sadržaj svih 49 tablica nepromijenjen.

## Povrat

Privatna mapa `backups/GPS-20261212-consumption-shopping-01/` sadrži prethodni izvor, HTML, manifest, kopiju baze te arhive prije i nakon aktivacije. Dok je ovo izdanje aktivno, iz produkcijske mape pokreni `py -3.14 backups/GPS-20261212-consumption-shopping-01/deploy.py rollback` za povrat prethodnog HTML-a i provjeru obje adrese. Povrat zadržava bazu i naknadne unose. Git se usklađuje zasebnim povratnim commitom nakon pregleda promjena.

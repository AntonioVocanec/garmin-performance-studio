# GPS-20261212-declaration-01

Izdanje je aktivirano i provjereno 2026-12-12T20:02:53.431970+01:00. Aplikacijski commit je `09e2a57dc6fbccfe1a2b82b06f7fc7b911260f1c`. Prethodno izdanje je `GPS-20261212-overview-integrity-01` s Git polazištem `653a52f78b6f97d73bca9191c87f571bc321932b`.

## Uredi deklaraciju

U Katalogu su naziv i nutritivne vrijednosti odmah dostupni uz jednu oznaku osnovice na 100 g ili 100 ml. Mikronutrijenti, alergeni i podaci o izvoru otvaraju se zasebno. Uređivanje postojeće deklaracije čuva jedinicu zalihe, masu po jedinici i prag niske zalihe. Postavke zaliha ostaju dostupne pri prvom unosu, a Dopuni i dalje služi za primitak količine.

## Provjera isporuke

- U izdvojenom okruženju prošlo je 29 backend testova i 89 provjera u preglednicima, 71 u Chromiumu i 18 u Firefoxu. Provjereni su unos i uređivanje, USDA namirnica po komadu, deklaracije na 100 g i 100 ml, mikronutrijenti, alergeni, razlikovanje nule od nepoznate vrijednosti i očuvanje podataka o zalihama.
- Svelte i TypeScript prošli su bez pogrešaka i upozorenja. Dvije produkcijske izgradnje podudaraju se po SHA-256 za svih 158 datoteka. Vite i dalje javlja upozorenje o veličini paketa ECharts.
- Preko lokalne i Tailscale adrese provjereni su dostupnost poslužitelja, sve datoteke izdanja te 35 datoteka prethodne verzije. Ranije otvorena kartica zadržala je upit za recepte i naknadno učitala Potrošnju. Aktivacija je izvršena zamjenom ulaznog HTML-a bez restarta poslužitelja.
- Na obje adrese Chromium je provjerio prvi unos i odvojen prikaz deklaracije u Katalogu. Na širinama 320, 390, 862 i 1366 px provjereni su otvaranje i zatvaranje prijema i uređivanja, vidljivost polja i otvaranje dodatnih odjeljaka. U provjerenim tokovima nije bilo pogrešaka ni upisa u Prehranu. Fizički uređaji nisu testirani.
- Aktivna baza i kopija prošle su provjere integriteta i stranih ključeva. Verzija sheme ostala je 21, a sadržaj svih 49 tablica nepromijenjen.

## Povrat

Privatna mapa `backups/GPS-20261212-declaration-01/` sadrži prethodni izvor, HTML, manifest, kopiju baze te arhive prije i nakon aktivacije. Dok je ovo izdanje aktivno, iz produkcijske mape pokreni `py -3.14 backups/GPS-20261212-declaration-01/deploy.py rollback` za povrat prethodnog HTML-a i provjeru obje adrese. Povrat zadržava bazu i naknadne unose. Git se usklađuje zasebnim povratnim commitom nakon pregleda promjena.

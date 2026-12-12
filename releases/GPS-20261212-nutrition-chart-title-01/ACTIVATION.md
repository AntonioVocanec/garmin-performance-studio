# GPS-20261212-nutrition-chart-title-01

Aplikacijski commit `d55f23359aaf1278256f0ab17459ba6fcb80eeee` aktiviran je i provjeren 2026-12-12T19:17:43.766929+01:00. Prethodno izdanje je `GPS-20261212-nutrition-trend-goals-01` s Git polazištem `f5161fb13f991d3b9670e76653ddc3a4e5958899`.

## Prehrana → Trendovi

Grafikon ispod dnevne usporedbe prikazuje naziv odabranog nutrijenta i razdoblje, primjerice **Proteini · 7 dana**. Uz naslov stoje grupiranje i jedinica. Isti se naziv koristi u sažetku tablice i pristupačnom opisu grafikona. Zadržani su svi izračuni i odabir dana. Promjena obuhvaća jednu komponentu i tri testne datoteke.

## Provjere

- Typecheck je završio bez pogrešaka i upozorenja. Ponovljeni produkcijski build podudara se s provjerenim QA paketom po SHA-256 za svih 159 datoteka.
- Pet ciljanih Playwright paketa prošlo je u Chromiumu i Firefoxu, po 38 scenarija. U prvom prolazu Chromiuma popis za primitak namirnice učitao se prije dovršetka spremanja. Ponovljeni ciljani paket prošao je na novoj QA bazi. Provjereni su i vitamin B12 te promjena razdoblja.
- Na lokalnoj i Tailscale adresi provjereni su health i kontrolni zbrojevi za po 159 datoteka te 32 prethodna resursa. Ranije otvoreni tab učitao je grafikon nakon aktivacije. Restart poslužitelja nije bio potreban.
- Chromium je na obje adrese provjerio svih šest osnovnih naslova, sažetke i pristupačne opise, tablicu za proteine, odabrani dan, povratak i širine 320, 390, 862 i 1366 px. Bez HTTP i konzolnih pogrešaka u provjerenim tokovima. Fizički uređaji ostaju OPEN.
- SQLite kopija i aktivna baza prošle su integrity_check i foreign_key_check. Isti sadržaj svih 49 tablica, bez promjene sheme. Privatni podaci ostaju izvan Gita.

## Povrat

Privatna mapa `backups/GPS-20261212-nutrition-chart-title-01/` sadrži kopiju `before.sqlite3`, prethodni izvor i manifest, prethodni HTML te provjerene arhive prije i nakon aktivacije. Ako je ovo izdanje još aktivno, pokreni `py -3.14 backups/GPS-20261212-nutrition-chart-title-01/deploy.py rollback` iz produkcijske kopije. Prethodni HTML ponovno povezuje zadržane resurse. Skripta provjerava prethodne datoteke na obje adrese i ostavlja bazu na mjestu. Za trajni povrat uskladi Git zasebnim povratnim commitom nakon pregleda izmjena.

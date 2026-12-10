# Ažuriranje grafikona pri promjeni datuma

Izdanje `GPS-20261210-chart-refresh-01` koristi aplikacijski commit `5e436bb270b118f778d2ad9e5f2913b21f444150`. Prethodno aktivno izdanje bilo je `GPS-20261210-lab-performance-01`.

Jednake anotacije i nepromijenjen raspon ne invalidiraju grafikone. Promjene se sjedinjuju do idućeg okvira prikaza. Skriveni grafikoni zadržavaju instancu dok je njihov odjeljak zatvoren, a nakon otvaranja koriste zadnji kontekst. Uklonjene se instance brišu iz popisa za osvježavanje. Formatiranje datuma koristi zajedničke formatere uz iste hrvatske oznake.

## Mjerenje

Osam izmjena datuma po buildu, u novim Chromium kontekstima na 390 CSS px uz 4× sporiji procesor i iste sintetičke odgovore. Prije zadane serije otvoren je graf sna pa je aktiviran Pregled. Mjerenje uzima razliku CDP TaskDuration od promjene datuma do 45. okvira nakon događaja. To je trošak rada glavne niti u testnom intervalu.

| Mjera | Prethodno | Aktivno |
|---|---:|---:|
| Medijan CPU rada | 208,5 ms | 155,5 ms |
| Promjene koje su ponovno stvorile skriveni graf sna | 8/8 | 0/8 |

Kontekst nakon otvaranja potvrđen je zasebnim testom koji provjerava sadržaj tablice grafikona. Prethodni build pao je na provjeri očuvanja instance. Dobivena razlika odnosi se na provjereni scenarij, uz izvorne podatke, istu mrežnu simulaciju i isti broj izvora.

## Verifikacija

- Završni build i typecheck prošli su. Prošlo je 285 Chromium testova, 278 backend testova i 53 ciljana Firefox testa. U Firefoxu su dva Chromium-specifična testa preskočena. Vizualni pregled grafikona izveden je na 320, 390 i 1366 CSS px. Fizički telefon ostaje otvoren.
- Lokalna i Tailscale provjera potvrdile su promjenu datuma, očuvanje skrivenog grafikona, prikaz grafikona odgovarajućeg datuma nakon povratka te obradu ostalih glavnih modula. Svih 104 resursa po adresi odgovaraju manifestu. Nije bilo API upisa, HTTP ili JavaScript pogrešaka u provjerenim tokovima.
- Prethodno otvoreni tab zadržao je nespremljeni tekst i učitao odgođeni modul. SQLite provjere integriteta i stranih ključeva prošle su uz očuvane zapise. Aktivacija je izvršena bez restarta poslužitelja.

Kopija i dosadašnji resursi nalaze se u `backups/GPS-20261210-chart-refresh-01`. Za povrat provjeriti `previous-live-dist` prema `previous-manifest.json` te atomski vratiti prethodni `index.html`. Zadržati aktivnu bazu i hashirane datoteke obaju izdanja te provjeriti obje adrese.

# Poruke izvora i nastavak rada u Nalazima

Izdanje `GPS-20261210-ui-messages-01` koristi aplikacijski commit `e60c5810211aa4e0630799ea778470e596290099`. Prethodno aktivno izdanje bilo je `GPS-20261210-chart-refresh-01`.

Pregled razlikuje nepovezan Runna kalendar, privremeno nedostupan kalendar i kalendar bez nadolazećih trčanja. Nepovezano ili nedostupno stanje ima poveznicu na postojeće Izvore podataka. Oznaka aktualnog rasporeda vidljiva je uz dostupan nadolazeći trening. U Nalazima su odvojene poruke o arhivi i obradi PDF-a. Neuspjeli lokalni dohvat može se ponoviti iz odjeljka, a prethodna poruka o očitanju uklanja se pri novom pokušaju. Potvrda slanja OpenAI-ju i podaci potrebni za informirani pristanak ostaju vidljivi. U Zalihama je uklonjena rečenica koja je ponavljala naziv odjeljka.

| Visina kartice nepovezane Runne u QA-u | Prije | Poslije |
|---|---:|---:|
| 320 CSS px | 414 px | 98 px |
| 390 CSS px | 369 px | 98 px |
| 1366 CSS px | 309 px | 105 px |

Visine su očitane iz okvira kartice na istoj sintetičkoj snimci. Pregledane su snimke prije i poslije za Runna i Nalaze. Brojevi opisuju zauzeti prostor.

## Provjera i aktivacija

- Typecheck bez pogrešaka i upozorenja te produkcijski build prošli su na završnom kodu. Backend je prošao 278 testova. Na kandidatu prije jedne završne korekcije statusa PDF-a puni Chromium paket imao je 286 prolaza i jedan scenarij sa starim očekivanim tekstom. Ciljani Firefox paket imao je 42 prolaza i jedno preskakanje. Nad točno isporučenim buildom ponovljeno je po 16 ciljanih scenarija u Chromiumu i Firefoxu, uključujući ispravljeno očekivanje za Runna poruku, oporavak arhive i uklanjanje stare poruke pri novom očitanju. Novi scenariji reproducirali su staro ponašanje na prethodnom produkcijskom buildu.
- Lokalna i Tailscale provjera potvrdile su četiri modula, Runna i PDF prikaz, očuvanje navigacije, promjenu datuma i povratak na graf. Na obje adrese potvrđena su sva 104 resursa. Provjera je imala 0 testnih upisa, HTTP ili JavaScript pogrešaka. Prethodno otvoreni tab zadržao je tekst i učitao odgođeni modul.
- SQLite provjere integriteta i stranih ključeva prošle su uz očuvane zapise. Nije bilo migracije baze niti restarta poslužitelja. Fizički uređaj ostaje otvoren za provjeru.

Sigurnosna kopija nalazi se u `backups/GPS-20261210-ui-messages-01`. Za povrat potvrditi kontrolne zbrojeve prethodnih resursa prema `previous-manifest.json` i atomski vratiti prethodni `index.html`. Zadržati aktivnu bazu i hashirane datoteke obaju izdanja te provjeriti obje adrese.

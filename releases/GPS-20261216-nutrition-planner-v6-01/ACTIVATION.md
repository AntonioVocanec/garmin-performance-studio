# Nutrition Intelligence V6 · Planer obroka

**GPS-20261216-nutrition-planner-v6-01 · DEPLOYED & VERIFIED**
Aktivni izvor `7e6d887a4cc1c6351f98c86657d48186f862d5e1`. Prethodno izdanje `GPS-20261216-nutrition-planner-v5-01`. Manifest sadrži SHA-256 izvora i posluženih datoteka. Rezultati su u `verification.json`.

Planer u Prehrani koristi postojeće recepte, deklaracije, zalihe, dnevnik i ciljeve. Dopuna dana, djelomična ili potpuna zamjena te simulator koriste podatke odabranog datuma. Dodatnu namirnicu uz recept treba evidentirati zasebno. Spremanje varijante i dnevnički unos zahtijevaju potvrdu. Promjena kataloga u drugoj kartici odgađa osvježavanje za vrijeme rada s nacrtom. Bez obavijesti iz lokalne pohrane dostupan je gumb Osvježi izbor.

## Provjere

- Završni `pnpm check` prošao je bez grešaka i upozorenja. `pnpm build` prošao. Podudarnost svih 189 datoteka provjerena je prije i nakon pokretanja testova.
- Chromium u odvojenim QA bazama ima 216 različitih prolaznih slučajeva Prehrane. Uz ciljane provjere Planera ukupno ih je 241. Pri ranijem zajedničkom izvođenju jedan test diktiranja obroka nije našao očekivani USDA odabir u popunjenom katalogu. Cijela datoteka `nutrition-meal-text.spec.ts` prošla je u čistoj bazi.
- Chromium, Firefox i WebKit prošli su svaki po 33 ciljane provjere, uključujući računske testove u Nodeu. Chromium se preklapa sa širim paketom. Izvedeni su `nutrition-intelligence`, `nutrition-trends-v8`, `planner-cooking`, `planner-v5`, `planner-v6` i `planner-v6-scale`.
- Prije završne dorade ponovnog uređivanja gramaže prošlo je 899 Python testova. Backend je nepromijenjen. U odvojenom paketu `background-session` na V5 i kandidatu V6 prošlo je 7/11. Četiri ista pada odnose se na sidro Pregleda, broj navigacijskih stavki Treninga, karticu sna i polje dnevnika u Laboratoriju. To ostaje otvoreno izvan Planera.
- Test rasta `tests/e2e/planner-v6-scale.spec.ts` pokriva 1.001 recept i 10.002 namirnice, naknadno dodane najbolje izbore, redoslijed i identifikatore, izmjene, brisanje, osnovice, povijest porcija te razliku nule i nepoznatog podatka. To je provjera računskog dijela na sintetičkom katalogu.
- Osam QA agenata ispitalo je integraciju tijekom izrade. Ponovljene su provjere pronađenih nedostataka. Ocjene su subjektivne.

| QA | Opseg | Ocjena / 10 |
|---|---|---|
| 1 | Rast kataloga i neovisni preračun | 9,5 |
| 2 | Višestruka zamjena i spremanje varijante | 9,5 |
| 3 | Kulinarska ograničenja i pretraga | 9 |
| 4 | Fokus i raspored na 320, 390 i 1440 px | 10 |
| 5 | Povijest 7, 28 i 90 dana te nepoznati dani | 9,5 |
| 6 | Cijeli obrok i pojedinačna stavka | 9,5 |
| 7 | Pet kartica, zaštita nacrta i ručno zadana količina | 10 |
| 8 | Porcije i prijenos u obrazac za unos | 10 |

## Aktivacija i povrat

Aktiviran je provjereni frontend uz zadržavanje ranijih resursa. Bez restarta poslužitelja i migracije. Lokalno i preko Tailscalea provjereni su health, 161 ruta u specifikaciji, 189 datoteka izdanja i 51 zasebna datoteka prethodnog izdanja. Chromium je na obje adrese čitao aktualni katalog i dnevnik uz blokirane upise. Provjereni su odabir dana, prioriteti, porcije, zamjena večere, povijest i simulator s dvije zamjene. Nije bilo pogrešaka konzole, HTTP pogrešaka ni vodoravnog prelijevanja. Fizički Android i iPhone ostaju OPEN.

Lokalna mapa `backups/GPS-20261216-nutrition-planner-v6-01/` sadrži provjerenu SQLite snimku `database.sqlite3`, prethodni izvor, manifest, frontend oba izdanja i patch. Integritet je uredan, bez povreda stranih ključeva. Usporedba svih 31 nutritivnih tablica nije našla razlike.

Za povrat s ovog izdanja iz korijena produkcijske kopije pokreni `py -3.14 -B backups/GPS-20261216-nutrition-planner-v6-01/deliver.py rollback`. Skripta provjerava aktivnu verziju, vraća prethodni HTML i provjerava resurse na obje adrese. Ne vraćaj bazu zbog UI regresije. Za trajni povrat uskladi Git zasebnim revertnim commitom aplikacijskog izvora i evidentiraj izvedeni povrat.

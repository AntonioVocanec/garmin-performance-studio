# Running Economy V2 · GPS-20261217-running-economy-v2-02

17. prosinca 2026. · DEPLOYED & VERIFIED · implementacija `c399e71649e52bd9fcc6da2f326d1c488ea8f3b5`

Korisnik je u izvornom razgovoru izričito odobrio individualnu aktivaciju, provjere, Git i push. Neposredni prethodnik je [GPS-20261217-readiness-v2-02](../GPS-20261217-readiness-v2-02/ACTIVATION.md) na `03fe384054dd1e5c3af45d98fccdeb95b423abf8`.

[Manifest i popis datoteka](release-manifest.json) · [Rezultati](verification.json) · [Korištenje i integracija](../../RUNNING_ECONOMY.md)

## Opseg i zaštite

| Sačuvani alat | Izdanje | Implementacija | Potvrda | Izvori prema SHA-256 |
| --- | --- | --- | --- | ---: |
| Hill Score V2 | [GPS-20261216-hill-score-v2-02](../GPS-20261216-hill-score-v2-02/ACTIVATION.md) | `238c907c` | `c3ea24ad` | 13 |
| Health Status V2 | [GPS-20261216-health-status-v2-02](../GPS-20261216-health-status-v2-02/ACTIVATION.md) | `71da871f` | `1b96fcee` | 6 |
| Pulse Ox Acclimation V1.2 | [GPS-20261216-pulse-ox-v12-02](../GPS-20261216-pulse-ox-v12-02/ACTIVATION.md) | `cbc84f5a` | `d13d7fcd` | 11 |
| Training Readiness V2 | [GPS-20261217-readiness-v2-02](../GPS-20261217-readiness-v2-02/ACTIVATION.md) | `9a496d30` | `03fe3840` | 11 |

Provjera Git objekata utvrdila je da su sve tri zajedničke datoteke bile identične na `d69ee5cd`, na `03fe3840` i u produkciji prije objave. Sačuvan je izvorni diff pri uključivanju novog mastera. Dodatna usporedba izvan donjih područja utvrdila je identičan sadržaj.

- `frontend/index.html` zadržava jedan spremnik sažetka. Unutarnji sadržaj stvara Summary.svelte. Sačuvano je svih šest zaštitnih napomena, odjeljaka, panela i korijena.
- `frontend/src/legacy/dashboard.ts` mijenja samo uvoze za sažetak i showEconomy. Jedan odgovor profila hrani oba prikaza. Postojeći graf, odgođeno učitavanje, upravljanje datumom, osvježavanje i CSV ostaju dostupni.
- `frontend/src/styles.css` uklanja tri retka stilova starog sažetka. Novi stilovi vezani su za Running Economy.

Izvorni model, poslužitelj, normalizacija, API, navigacija, servisni radnik i ostali alati nisu mijenjani. Zajednički redizajn Trening & Load V2 i osobni izvozi ostaju izvan izdanja. Provjereni su sažeci svih 23 zatečenih lokalnih datoteka izvan Gita.

## Rezultati i ispravci

- Prošla su 903 Python i 43 Node testa. Osobni HTML uspoređen je s ranijim izvozom bez mreže u sva tri preglednika. `pnpm check` prošao je bez dijagnostike. Dvije izgradnje dale su identičnih 189 datoteka. Ostaje upozorenje o veličini paketa ECharts i RunAnalysis.
- Running Economy prošao je 27 od 27 Playwright provjera u Chromiumu, Firefoxu i WebKitu. Širine su 320, 390, 768, 1366 i 1920 px. Provjereni su izravna poveznica i ponovno učitavanje, jedna kartica u Trendovima, datum bez mjerenja, promjena datuma u Trendovima, sva tri raspona, referenca, decimalne vrijednosti, obnova mjerenja nakon osvježavanja i prazna povijest. U prvoj izvedbi WebKit je kliknuo dok se stranica pomicala. Test sada koristi smanjene animacije. Navigacija aplikacije je neizmijenjena.
- Kod pripreme V2 ispravljeni su lomljenje brojki okomite osi, zaostala tablica nakon prelaska na prazno razdoblje i pokretanje EChartsa u samostalnom HTML-u. Na 365 kalendarskih redaka sa samo tri procjene 210, 205 i 202 puni prikaz daje −8, sažetak dva dana i −3, a 28 dana jednu procjenu bez usporedbe.
- Šira provjera u prvom prolazu dala je 306 od 309 prolaza. Tri slučaja iz WebKita ponovljena su na prethodnom izdanju i kandidatu. Analiza spremljenih dionica prošla je na oba. Dva scenarija Nutrition Intelligence sa simuliranim odgovorima i dopuštenim servisnim radnikom ostala su neuspješna na oba izdanja. U izdvojenoj usporedbi uz blokiran servisni radnik i jednake simulirane podatke prošla je 21 od 21 provjere na svakom izdanju, uključujući ta dva scenarija. Ostaje ograničenje automatizacije WebKita s aktivnim servisnim radnikom. Kod Prehrane i Analize trčanja ostao je isti.
- Prije aktivacije, s kandidatom i nakon aktivacije Chromium je na lokalnoj i Tailscale HTTPS adresi provjerio stvarni Garminov profil, navigaciju i povratke na 1366 i 390 px. Otvoreni su Pregled V1, Trening & Load, svih pet alata, Analiza trčanja, Prehrana i Laboratorij. Bez JavaScript iznimaka, HTTP grešaka i zahtjeva za pisanje. Stvarni podaci nisu zapisani u izvještaj.
- Na svakoj adresi provjereno je 189 datoteka novog izdanja i 54 zadržane datoteke prethodnog izdanja. Poseban Chromium profil s aktivnim servisnim radnikom korišten je prije i nakon prijelaza. Provjereni su kontrolirano ponovno učitavanje, HTML u predmemoriji i dva čitanja svih 91 JS/CSS datoteka po adresi. Fizički uređaj i čitač ekrana nisu testirani.
- Poslužitelj nije restartan. Ostala je ista 161 API ruta. SQLite je na verziji 21, provjera integriteta prolazi i nema prekršenih stranih ključeva. Otisci svih 53 tablice podudarali su se neposredno prije i nakon prijelaza. Pri kasnijoj provjeri kroz aplikaciju sedam tablica aktivnosti, mjerenja i plana imalo je novija vremena sinkronizacije 11 do 12 sekundi nakon provjere aktivacije. Ostalih 46 otisaka zadržano je i integritet je ponovno potvrđen. Usporedba otisaka ne identificira svaku pojedinačnu promjenu unutar osvježenih tablica.

## Povrat na prethodno izdanje

Zadržane su stare datoteke s hashom. Dodane su 54 nove, a ulazni HTML zamijenjen je atomski na kraju. U izdvojenoj mapi uspješno je ponovljen prijelaz s prethodnog izdanja na kandidata i natrag uz provjeru 189 datoteka u svakom koraku. Produkcijski povrat nije pokrenut.

Prije eventualnog povrata potvrditi da je aktivno upravo ovo izdanje i da SHA-256 lokalne skripte odgovara polju `rollbackScriptSha256` u manifestu. Iz glavne kopije pokrenuti

```powershell
py -3.14 -B backups/GPS-20261217-running-economy-v2-02/deliver.py rollback
```

Skripta provjerava prethodni paket i zadržane datoteke, vraća ulazni HTML te provjerava obje adrese. Povrat korisničke baze nije dio postupka. Za trajni povrat izvornog koda potrebno je zasebno poništiti implementacijski commit.
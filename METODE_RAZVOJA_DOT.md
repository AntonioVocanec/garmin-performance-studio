# Garmin Performance Studio – prva Dotova revizija
2026-12-23

## Odluke

Zadržati provjerene ugovore prethodnih izdanja pri daljnjim izmjenama. Izvorni zapis premješten iz METODE_RAZVOJA.md.

## Izmjene

### 2026-12-23 | Dotova završna revizija | P1

Aktivirano GPS-20261223-dot-p1-02, kod 6b85a192. U studio_analytics/activity_sync.py stari zapisi dobivaju status po dijelovima. Sama oprema ne znači mjerenje. Nepoznati dijelovi čekaju ručnu provjeru uz postojeća ograničenja dohvata. U garmin_mcp_source.py, app.py i studio_analytics/load_ratio_history.py neispravan ugovor blokira samo istu generaciju veze. Ručna dopuna gleda i praznine Chronic Loada unutar 28 dana uz postojeću odgodu. Automatika ostaje na današnjem danu. Pregled u frontend/src/overview/vault132.ts oslobađa neuspjele pokušaje otvaranja pohrane i učitavanja ključa kako bi ponovni klik spremio skicu.

Prošlo 36 Python testova, 20 provjera izdavanja, pnpm check i build, 10 Chromium scenarija i 6 ciljanih provjera u tri preglednika uključujući naknadno pokrenut scenarij dvaju profila. Potvrđena objava na dvije adrese po 193 datoteke uz HTTP 304. Bez fizičkog uređaja ili ručne dopune privatne povijesti. Detalji u gps-dot-final-20261223.

### 2026-12-23 | Dotova završna revizija | 19 P2 i 7 P3

- BE-01–06. server.py, app.py i studio_diagnostics.py prate datume po izvoru prije spajanja. Oštećen dnevnik označava se uz očuvanu valjanu osnovu Endurance i Tolerance. Skupni dohvat više ne datira tri arhive. Zasebna lokalna provjera Runna arhive stari preko ponoći. Dugi odmak 429 zadržava razlog i rok kad je prikaziv. API bez posebnog pravila dobiva private, no-store.
- BE-08–09. studio_analytics/run_queue.py za pasivni status prepoznaje nepromijenjene datoteke po identitetu i metapodacima. Ponovno čitanje 90 trčanja palo je s 90 na 0 parsiranja, nakon izmjene jednoga ponovno se učitava samo taj zapis. server.py zadržava SQLite online backup i zaštitu redoslijeda s brisanjem nalaza. Medijan usporednog indeksiranog čitanja u sedam mjerenja na sintetičkoj bazi od 5.120 redaka pao je sa 110,81 na 1,93 ms.
- FE-CACHE-02, FE-PWA-01, OL-01–04. Pregled i Trening dijele istodobna tjedna čitanja u weekApi.ts (2 na 1). Raspored razlikuje prazan i nedostupan kalendar. Laboratorij izbjegava ponovljeni opis. Ažurirani scenariji za san i izvore. Vite i scripts/pwa/navigation-worker.js čuvaju prethodno i sadašnje izdanje te odgađaju čišćenje uz otvorene kartice ili nepotpune podatke o izdanjima. Pri prvoj instalaciji tijela odgovora čitaju se odmah. Provjereni su prekid, oporavak i 100 izmjena izdanja u simulaciji.
- TL-03–07 i FE-UX-01. U chartDayArchive.js i training_log.py godišnji graf koristi includeOlder=false, puni dohvat ostaje zadani. Na 5.000 starih i 10 novijih aktivnosti odgovor je pao s 1.216.413 na 2.473 B, medijan lokalnog dohvata sa 69,9 na 6,4 ms. Ispravljeni su savjet za vezu, prikaz ponavljanja i testovi VO₂, Hill, Acute i Running Economy.
- GPS-NUT-001–006. FoodCatalog čuva točan postotak, popis kupnje prikazuje komade. Provjereni su odabir osnovice po komadu i 100 g, javni katalozi u čistoj kopiji i odvojeni načini dohvata. nutrition/routes.py i service.py grupiraju čitanja i nude /recipes/choices. Za 62 sintetička recepta s po jednim sastojkom dnevnik je prešao sa 126 na 2 SQL upita i sa 177.518 na 14.811 B, medijan 21 mjerenja s 11,27 na 3,73 ms. Puni odgovor zadržava sadržaj uz 3 upita.

Provjere obuhvaćaju 231 Python test poslužitelja, 158 Prehrane, ciljane testove Treninga, 20 provjera izdavanja, pnpm check i build, 52 zajednička Chromium scenarija te po šest završnih provjera PWA u Chromiumu i Nodeu. Rezultati skupina se preklapaju. Dvije starije provjere uklonjenih tjednih zbrojeva u training-load-v32.spec.ts padaju i na prethodnom izdanju. Mjerenja su lokalna i sintetička, bez fizičkog uređaja i vanjskog Garmin dohvata.

Aktivirano GPS-20261223-dot-final-02, kod b7875d83 i 7a7af1ce. Nakon restarta potvrđeno 193 datoteke po adresi, HTTP 304, nova OpenAPI shema i sedam poslužiteljskih datoteka. Detalji u gps-dot-final-20261223.

## Provjere

Opseg testova i ograničenja navedeni su uz prethodna izdanja.

## Otvoreno

Ponovljena revizija R2 ima poseban zapis.

## Izvori

METODE_RAZVOJA.md i privatni Wiki gps-dot-final-20261223.

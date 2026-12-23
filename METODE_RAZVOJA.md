# Garmin Performance Studio – pravila razvoja i evidencija poboljšanja
2026-12-23

## Odluke

Ovo pravilo vrijedi za svaki novi alat, poboljšanje, ispravak i novu metodu u Pregledu, Treningu & Load, Prehrani, Laboratoriju i zajedničkim dijelovima aplikacije.

1. Prije razvoja pročitaj ovaj dokument i upute pogođenog modula. Usporedi s privatnom Wiki stranicom `gps-metode-razvoja` i provjeri stvarni kod. Ako se zapisi razlikuju, prvo uskladi novije potvrđene odluke iz obje kopije. Sačuvaj tuđe dopune.
2. Pronađi postojeću implementaciju koju možeš ponovno upotrijebiti. Zapiši očekivani učinak i način provjere. Kod ubrzanja izmjeri početno stanje na istom scenariju.
3. U sklopu iste promjene dopuni odjeljak Izmjene i dokumentaciju modula ako se promijenio njegov ugovor. Za svako poboljšanje navedi datum, modul, problem, primijenjenu metodu, izvor u kodu, provjeru i rezultat, ograničenja te status. Razlikuj prijedlog, testirano, aktivirano i povučeno. Izdanje upiši tek nakon potvrđene aktivacije. Kod zamjene metode označi što je zamijenila.
4. Prije završetka prenesi usklađeni tekst ovog dokumenta u privatni Wiki kroz Harvest pod stalnim ID-om `gps-metode-razvoja`. U izdvojenoj kopiji uskladi i primjerak u glavnoj kopiji. Detalje zadatka sačuvaj pod njegovim ID-om. Ako zapis naraste do ograničenja Harvesta, premjesti detaljne stare zapise u imenovane Markdown arhive i zrcali ih u Wiki. Ovdje zadrži sažetak i reference.
5. Provjeri sadržaj obiju kopija, indeks i poveznice. Ako sinkronizacija nije potvrđena, navedi što nedostaje. U dokumentaciju ne stavljaj osobne podatke, ključeve, privatne adrese ni sirove ispise. Ovo pravilo ne daje ovlasti za objavu ili restart.

### Što treba očuvati

- Učitavaj samo potreban prikaz. Neovisne zahtjeve pokreni paralelno. Kod može biti spreman prije odabira, a čitanje privatnih podataka pokreće potvrđena radnja ili otvaranje prikaza.
- Predmemoriju veži uz odgovarajući datum, parametre i verziju. Spoji istodobna jednaka čitanja gdje je sigurno. Nakon izmjene ili sinkronizacije osvježi pogođene podatke i provjeri drugu karticu. Zakašnjeli odgovor ne smije zamijeniti noviji odabir.
- Za statičke datoteke koristi oznake sadržaja. HTML mora moći otkriti novo izdanje. Service worker ne sprema privatne API odgovore. Provjeri i rad nakon prekida veze.
- Kod prekida mreže omogući razumljivu poruku i siguran ponovni pokušaj. Prije ponavljanja upisa osiguraj da se ista akcija neće primijeniti dvaput.

## Izmjene

Potvrđena poboljšanja od 23. 12. 2026. u nastavku su aktivirana. Oznake izdanja imaju prefiks `GPS-20261223-`.

| Područje | Problem i primijenjena metoda | Dokaz i izdanje |
| --- | --- | --- |
| Zajednički prikaz | Ranije učitavanje dva zajednička stila i stila odabranog prikaza. Mali početni Vite modul ugrađen je u HTML. | `vite.config.ts`, `frontend/index.html`. Jedan zahtjev manje po ulasku zbog ugrađenog modula. `speed-02`, `speed-05`, `speed-06`, `speed-10`. |
| Laboratorij | Na izravnom ulasku čitanje arhive ide paralelno s pripremom prikaza. Nakon greške ponavlja se čitanje. | `frontend/src/startup.ts`, `frontend/src/legacy/dashboard.ts`, `lab-startup.spec.ts`. Jedno početno čitanje. `speed-03`. |
| Prehrana | Dnevnik se priprema bez čekanja zasebnog API modula. Povezane pomoćne datoteke učitavaju se zajedno. | `frontend/src/startup.ts`, `vite.config.ts`. Grupiranje je uklonilo četiri zahtjeva. `speed-04`, `speed-09`. |
| Promjena kartica | Primarni pritisak priprema kod prikaza. Odustajanje ne otvara prikaz i ne pokreće čitanje njegovih podataka. | `frontend/src/main.ts`, `tests/e2e/tab-cache.spec.ts`. Potvrđeno ponovno korištenje modula. `cache-01`, b496879f. |
| Ponovno otvaranje | Verzija skripte training-outbox.js određuje se po sadržaju. Skripta je uključena u izvanmrežnu navigaciju. | `vite.config.ts`. Nije ponovno preuzeta pri 32 testna učitavanja. `cache-01`, b496879f. |
| Sva četiri modula | Server provjerava If-None-Match za / i /index.html. Aktualni ETag daje 304 bez tijela, promijenjeni HTML daje 200. | `app.py`, `tests/test_shell_revalidation.py`. Na obje adrese potvrđeno 21 805 na 0 bajtova tijela odgovora uz gzip. `repeat-02`, d42192c0. |

### 2026-12-23 | I01 i G03–G04

Razlikuj prekid, istek i neispravan odgovor nakon primitka zaglavlja. Velike odgovore godišnje arhive pripremaj u radnoj dretvi uz očuvanje ugovora. Dokazi i izdanja u `METODE_RAZVOJA_I01_G04.md` i Wiki gps-metode-razvoja-i01-g04.

### 2026-12-23 | R3 | Pregled, Trening & Load, Prehrana, Laboratorij i PWA

Aktivirano GPS-20261223-perf-core-03, 23. 12. 2026. u 09:50 CET, Git 0ac02299. Nakon restarta potvrđeno 188 datoteka na obje adrese, tri datoteke backenda i nepromijenjen OpenAPI. Sintetička mjerenja prije i poslije obuhvatila su po 608 scenarija bez zabilježenih pogrešaka. Medijani ponovnog učitavanja (ms) za Pregled 233 → 218, Trening 206 → 207, Prehranu 193 → 196, Laboratorij 180 → 160. Dobitak nije jednak u svim prikazima.

Tijekom 30 minuta na početnom izdanju ovog nastavka odrađeno je 3.666 ciklusa. Završno izdanje prošlo je dodatnih 120 ciklusa uz kontrolirano čišćenje memorije. Stabilni brojevi DOM čvorova i slušatelja ne isključuju rast memorije. Pratiti zauzeće na duljim sesijama. Detalji u privatnom zapisu gps-astra-performance-optimization-20261223.

| ID i područje | Problem i primijenjena metoda | Dokaz i ograničenje |
| --- | --- | --- |
| B03, B04 – dnevnik | Potvrda upisa cijelog dana prekida zastarjelo obično čitanje istog dana. Prisilno osvježavanje i drugi dan ostaju neovisni. | frontend/src/lib/dailyNutritionCache.ts, tests/daily-cache-ack.test.mjs. Dva slučaja prethodno su ostavljala stari zahtjev aktivnim. |
| B04 – Laboratorij | Spremanje, ispravak i brisanje javljaju drugim karticama samo nasumičnu oznaku verzije. Aktivni uređivač zadržava nacrt, odgođeno čitanje čeka završetak uređivanja. Prvi pristup localStorage osigurava primanje događaja u testiranom WebKitu. | frontend/src/lib/api.ts i frontend/src/legacy/dashboard.ts, lab-remote-revision.spec.ts. Tri scenarija u tri preglednika. Uz isključenu lokalnu pohranu ostaje ručno osvježavanje. |
| B05, I04 – PWA | Neuspjelo dohvaćanje obvezne datoteke prekida pripremu paketa prije spremanja dijela resursa. HTML se mijenja nakon spremanja svih obveznih datoteka. | scripts/pwa/navigation-worker.js, pwa-shell-admission.test.mjs i pwa-bc-release-admission.spec.ts. Nema brisanja resursa otvorenih kartica. Test prve instalacije provjerava cijeli stvarni popis ovisnosti jer Vite može ugraditi ulazni kod u HTML. |
| C01–03 – Pregled | Plan budućeg dana u V1 preskače dohvat povijesti temperature kože. Sat koristi postojeći minutni događaj umjesto zasebnog intervala od 15 sekundi. | legacy/dashboard.ts, lib/dashboardDate.ts i overview/OverviewV1.svelte u frontend/src. Testovi overview-future-sources, overview-clock-minute i overview-optional-source pokrivaju prijelaze vremena, fokus i nepoznatu vrijednost uz ostale dostupne izvore. |
| D01–03 – Trening | Arhivski popis gradi se u Detaljima aktivnosti. Prazan tekst pretrage preskače normalizaciju svakog naziva. Dijele se formati brojeva, ponovni odabir aktivnog razdoblja čuva graf i tablicu. | frontend/src/training/navigation.js, summary.js i ui.js. Na 1.000 aktivnosti uklonjeno 12 skrivenih redaka i 1.000 nepotrebnih normalizacija. Zadržano osvježavanje po povratku zbog novih aktivnosti. Testovi training-performance-rendering i training-localized-number. |
| E01 – dnevnik | Izračun niza potvrđenih dana čita datume unatrag po indeksu i prekida na praznini izvan nužnog razdoblja. | nutrition/service.py, test_diary_streak_scan.py. Za 3.650 dana s prekidom medijan 12,25 → 8,50 ms. Za 30 dana nema uvjerljive vremenske uštede. |
| E02 – namirnice | Lokalni upit bez dodatnih filtara čita deklaracije spajanjem tablica u jednom SQL upitu. Čuvaju se poredak i provjera identiteta. | nutrition/providers/usda_local_store.py, test_local_search_query_count.py. Uklonjeno do 100 dodatnih čitanja za 100 rezultata. Brzina ovisi o upitu. |
| E03–04 – upisi i fotografije | Sačuvane transakcije i ključevi za ponovljene upise. Provjereni gubitak odgovora, prekid prije potvrde, paralelna uređivanja i otpuštanje pretpregleda. | Izolirani testovi e03 i e04, e-perf-photo-lifecycle.spec.ts. Bez stvarnog AI poziva. |
| F01 – Laboratorij | Izravno otvaranje ne čeka dnevni zahtjev. Nakon prikaza uspješno učitane arhive na mreži pokreće se uobičajeno čitanje istog dana za Pregled, ako je Laboratorij još vidljiv. Povratak iz dnevnika prikazuje završenu arhivu ili lokalni pokušaj oporavka. | frontend/src/startup.ts, main.ts i legacy/dashboard.ts. Odbijena je varijanta bez dnevnog čitanja jer je usporavala prvi prijelaz u Pregled. Na simuliranoj sporijoj vezi medijan tog prijelaza uz odgođeno čitanje pao je s 346,5 na 164,5 ms u Firefoxu i s 471 na 274 ms u WebKitu. Po četiri uzorka po varijanti. Testovi lab-independent-entry, startup-history-date-owner i laboratorij-deferred-dashboard. |
| F02 – Laboratorij | Filtriranje istog skupa ne obnavlja opcije, sažetak i usporedbe. Redci se grupiraju jednim prolazom. Nova arhiva obnavlja izračune. | frontend/src/legacy/dashboard.ts i lab-archive-filter-work.spec.ts. U probnoj verziji za 48 nalaza po pet stavki medijan filtriranja 25,85 → 20,55 ms, šest uzoraka po verziji. |
| F03 – analiza nalaza | Radnik dovršava vlastiti status i nakon prekida čekanja. Starija analiza ne prepisuje status novije. Nema automatskog spremanja ni ponovnog slanja. | app.py, test_blood_lab_reports.py, lab-analysis-navigation-recovery.spec.ts. Dva reproducirana kvara u sintetičkoj obradi. |
| I01–03 – mreža | Odgovor dnevnog Pregleda s neispravnim poljem normalized odbija se prije pohrane. Valjani sljedeći odgovor može se odmah učitati. | frontend/src/lib/api.ts i tests/dashboard-network.test.mjs. Od 22 provjere prvo 18 uspješnih, potom 22. Uključuje 429, 5xx, prekinuto tijelo i oporavak bez automatskog ponavljanja upisa. |

### 2026-12-23 | Prehrana | Katalog i zalihe

Aktivirano GPS-20261223-perf-nutrition-01. U nutrition/service.py grupiraj čitanje deklaracija i prometa uz očuvanje transakcije pozivatelja. nutrition/availability.py filtrira u SQL-u. tests/test_nutrition.py provjerava sadržaj i broj upita. Medijan 31 čitanja na sintetičkoj bazi u ms za 401 namirnicu 118,6 → 15,7, za 400 stavki zaliha 48,0 → 4,5. Detalji u gps-prehrana-brzina-20261223.

### 2026-12-23 | Prehrana | Dnevnik, katalog, recepti i trendovi

Aktivirano GPS-20261223-perf-nutrition-02. Detalji u privatnom Wikiju gps-prehrana-brzina-20261223.

- NutritionShell.svelte i vite.config.ts učitavaju prikaz kataloga tek na zahtjev. Materijale koje treba i dnevnik grupiraj u nutritionShared. Prekidaj samo zaostala čitanja izvora obroka pri promjeni izvora, zatvaranju ili uklanjanju obrasca. Test nutrition-source-abort.spec.ts pokriva tri GET zahtjeva i novo otvaranje u tri preglednika.
- foodSearch.ts veže izvedene nazive i riječi uz objekt namirnice u WeakMap. Pri izmjeni naziva ili izvornog opisa obnovi unos. Poštuj postotke, marke i izvor opisa. Koristi se i kod prijedloga s fotografije. NutritionShell.svelte indeksira nedavne namirnice, SupplementStock.svelte pretraživi tekst, NutritionConsumption.svelte skup odabranih stavki.
- nutrition/routes.py i service.py tijekom jednog popisa recepata ponovno koriste cijenu po namirnici i jedinici, uključujući nepoznatu cijenu. Trendovi dohvaćaju samo korištene verzije recepata. tests/test_nutrition.py provjerava granicu jednog čitanja.
- Simulirani Chromium, 21 par, medijan prvog otvaranja 386 → 355 ms, preneseno 319396 → 304825 B uz jedan zahtjev više. Ponovno učitavanje 99 → 95 ms uz varijacije među serijama. Na 750 sintetičkih namirnica osam upita 38,66 → 6,73 ms. Kontrola 120 ciklusa bez JS pogrešaka. Pratiti rast memorije. Bez stvarnog telefona, privatnih podataka i vanjskog AI-ja.

### 2026-12-23 | Dugotrajnost Prehrane i zajedničkog HTTP klijenta

Aktivirano GPS-20261223-daily-load-02. U frontend/src/lib/api.ts prekini mjerač od 45 s čim GET završi ili zakaže, uključujući čitanje tijela. Ne pokreći ga za upise. tests/dashboard-network.test.mjs prošao je 23/23, a u tri preglednika 27/27 provjera. Na 1000 ciklusa obrasca i navigacije broj AbortSignal objekata u snimci pao je sa 708 na 15. To je uklanjanje privremeno zadržanih signala. Ukupna JS memorija nakon čišćenja varira, bez dokazanog ukupnog smanjenja. Kontrola s 2000 otvaranja i 100 namirnica te simulacija tri sata prošle bez JS i mrežnih pogrešaka. Detalji u gps-prehrana-brzina-20261223.

### 2026-12-23 | Training Load | Dnevni Load Ratio i Chronic Load

Aktivirano GPS-20261223-daily-load-02. app.py i studio_analytics/load_ratio_history.py pokreću provjeru današnjeg datuma minutu nakon starta i svakih 15 min. Novo očitanje nakon sata, uz postojeća ograničenja. scripts/studio_release/build_daily_load_companion.py gradi privatni dodatak iz provjerene verzije. Isti Garminov odgovor mora potvrditi datum i primarni uređaj. Chronic se sprema odvojeno od nepromijenjene povijesne snimke. loadFocus.js čita lokalno, bez zaključivanja iz omjera. Testovi test_load_ratio_history.py i load-ratio-history.spec.ts provjeravaju promjenu dana, pogrešan uređaj i osvježavanje raspona. Automatski odgovor potvrđen na obje adrese. Detalji u gps-dnevno-opterecenje-20261223.

## Provjere

Za promjenu odaberi primjenjive provjere prema riziku. Usporedi prvo otvaranje, ponovno učitavanje, prvi prijelaz i povratak na otvoreni tab. Razlikuj prikaz sučelja od spremnosti podataka. Navedi preglednik, uređaj ili simulaciju, broj ponavljanja, medijan, spore slučajeve i pogreške. Provjeri brzo mijenjanje datuma i kartica, prekid veze, spremanje i prikaz nakon ažuriranja gdje su relevantni.

Za repeat-02 prošlo je 50 provjera u Firefoxu i WebKitu te 20 provjera objave. U simulaciji veze 500 kB/s medijani drugog ponovnog učitavanja u Firefoxu u ms bili su Pregled 332 → 271,5, Trening 273 → 232,5, Prehrana 270,5 → 222,5 i Laboratorij 261 → 209,5. WebKit nije pokazao pouzdan dobitak. Nije mjeren fizički telefon.

### Sinkronizacija iz korijena usklađene radne kopije u PowerShellu

Nakon spajanja eventualnih razlika pokreni sljedeću provjeru. Prije prijenosa provjeri da Wiki nema novije dopune.

```powershell
$main = (git worktree list --porcelain | Select-Object -First 1) -replace '^worktree ', ''
function Read-StudioMethodText($path) {
    return ((Get-Content -LiteralPath $path -Raw -Encoding utf8 -ErrorAction Stop).Trim() -replace '\r\n', [char]10)
}
$doc = Read-StudioMethodText 'METODE_RAZVOJA.md'
if ($doc -cne (Read-StudioMethodText "$main/METODE_RAZVOJA.md")) { throw 'Uskladi glavnu kopiju.' }
$OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$doc | py -3.14 -I -B -X utf8 "$main/.agents/skills/harvest/save.py" --task-id gps-metode-razvoja
if ($LASTEXITCODE) { throw 'Harvest nije potvrdio upis.' }
$wiki = "$env:LOCALAPPDATA/ProjectWiki/GarminPerformanceStudio"
if ($doc -cne (Read-StudioMethodText "$wiki/tasks/gps-metode-razvoja.md")) { throw 'Provjeri razlike u tekstu.' }
Set-Location $main
py -3.14 -I -X utf8 "$HOME/.codex/wiki.py" check
if ($LASTEXITCODE) { throw 'Provjera Wiki indeksa nije prošla.' }
```

## Otvoreno

Ostaje mjerenje stvarnog telefona preko privatne veze. Mjerenje u simuliranom mobilnom prikazu ne opisuje fizički uređaj. Arhiva treninga potvrđuje nove zapise pri povratku. Ponovno razmotriti odgodu tog čitanja samo ako postoji pouzdan signal izmjene na poslužitelju.

## Izvori

Izvorne datoteke i testovi iz tablice, `frontend/src/training/chartDayArchive.js`, `frontend/src/training/navigation.js`, `scripts/pwa/navigation-worker.js`, `MAINTENANCE.md` i `PRODUCTION_PUBLISH.md`. Povezani zapisi privatnog Wikija imaju ID-eve `gps-speed-20261223`, `gps-cache-20261223` i `gps-speed-after-cache-20261223`.

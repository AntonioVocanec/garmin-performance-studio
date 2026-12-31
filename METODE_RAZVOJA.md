# Garmin Performance Studio – pravila razvoja i evidencija poboljšanja
2026-12-23

## Odluke

Ovo pravilo vrijedi za svaki novi alat, poboljšanje, ispravak i novu metodu u Pregledu, Treningu & Load, Prehrani, Laboratoriju i zajedničkim dijelovima aplikacije.

1. Prije razvoja pročitaj ovaj dokument i upute pogođenog modula. Usporedi s privatnom Wiki stranicom `gps-metode-razvoja` i provjeri stvarni kod. Ako se zapisi razlikuju, prvo uskladi novije potvrđene odluke iz obje kopije. Sačuvaj tuđe dopune.
2. Pronađi postojeću implementaciju koju možeš ponovno upotrijebiti. Zapiši očekivani učinak i način provjere. Kod ubrzanja izmjeri početno stanje na istom scenariju.
3. U sklopu iste promjene dopuni odjeljak Izmjene i dokumentaciju modula ako se promijenio njegov ugovor. Za svako poboljšanje navedi datum, modul, problem, primijenjenu metodu, izvor u kodu, provjeru i rezultat, ograničenja te status. Razlikuj prijedlog, testirano, aktivirano i povučeno. Izdanje upiši tek nakon potvrđene aktivacije. Kod zamjene metode označi što je zamijenila.
4. Prije završetka prenesi usklađeni tekst ovog dokumenta u privatni Wiki kroz Harvest pod stalnim ID-om `gps-metode-razvoja`. U izdvojenoj kopiji uskladi i primjerak u glavnoj kopiji. Detalje zadatka sačuvaj pod njegovim ID-om. Ako zapis naraste do ograničenja Harvesta, premjesti detaljne stare zapise u imenovane Markdown arhive i zrcali ih u Wiki. Ovdje zadrži sažetak i reference.
5. Provjeri sadržaj obiju kopija, indeks i poveznice. Ako sinkronizacija nije potvrđena, navedi što nedostaje. U dokumentaciju ne stavljaj osobne podatke, ključeve, privatne adrese ni sirove ispise. Ovo pravilo ne daje ovlasti za objavu ili restart.

6. Za novi alat ili izvor dopuni pravila u tests/test_freshness.py i provjeri ih prije izdanja. Ponovno koristi postojeći izvor ili dodaj pasivnu provjeru u studio_diagnostics.py. Za ručne i povremene unose nemoj očekivati svakodnevno mjerenje. Vrijeme dohvaćanja i datum očitanja provjeravaj odvojeno. Nadzor ne smije pokretati vanjske pozive ni bilježiti korisničke identifikatore ili vrijednosti.
7. Uz alat prikaži samo informaciju koja pomaže razumjeti rezultat ili odabrati sljedeći korak. Ukloni ponovljene opise, tehničke poruke i zapisnike iz korisničkog prikaza. Zadrži bitne razlike između procjene i mjerenja, privole i upute za oporavak.

### Što treba očuvati

- Učitavaj samo potreban prikaz. Neovisne zahtjeve pokreni paralelno. Kod može biti spreman prije odabira, a čitanje privatnih podataka pokreće potvrđena radnja ili otvaranje prikaza.
- Predmemoriju veži uz odgovarajući datum, parametre i verziju. Spoji istodobna jednaka čitanja gdje je sigurno. Nakon izmjene ili sinkronizacije osvježi pogođene podatke i provjeri drugu karticu. Zakašnjeli odgovor ne smije zamijeniti noviji odabir.
- Za statičke datoteke koristi oznake sadržaja. HTML mora moći otkriti novo izdanje. Service worker ne sprema privatne API odgovore. Provjeri i rad nakon prekida veze.
- Kod prekida mreže omogući razumljivu poruku i siguran ponovni pokušaj. Prije ponavljanja upisa osiguraj da se ista akcija neće primijeniti dvaput.

## Obvezna pauza redovne sinkronizacije pri popravcima (24.12.2026.)

- Prije svakog stvarnog popravka/izmjene Garmin Studija pauzirati redovni desetominutni MCP refresh tako da se nakon zavrsetka vec aktivnog zahtjeva/ciklusa ne prima novi. Ne prekidati zahtjev u tijeku, ne brisati red, brojilo, auth stanje ili guard. Potvrditi pauzu i zabiljeziti izvorno stanje. Ako jos ne postoji zaseban siguran prekidac za radnika, ne zaobilaziti zastite: privremeno zaustavljanje cijelog Studija trazi jasno odobrenje opsega i ponovni rad. Cisto pasivno citanje ili dijagnostika bez izmjene ne zahtijeva pauzu.
- Dok radnik miruje, izvrsiti odobreni popravak u izdvojenoj kopiji i propisane testove; aktivaciju samo sluzbenim postupkom, Git commit/push i eventualni restart/povrat samo u odobrenom opsegu. Nakon zavrsne provjere, ili nakon neuspjeha/otkazivanja rada, vratiti redovni refresh u izvorno stanje i potvrditi stvarni rad. Pauza ne smije ostati bez nadzora niti se koristiti kao zaobilazenje Garminovog ogranicenja.
- Desetominutni radnik sluzi aktualnim podacima, ne jednokratnoj povijesnoj dopuni. Za izricito odobrenu dopunu koristiti privremeni odvojeni posao kroz isti instalirani MCP i postojece zastite; bez konkurentskih sesija, samo tocno odobreni nedostajuci datumi, lokalno spremanje i provjera. Zatvoriti privremeni posao pa ponovno pustiti redovni radnik. Ne objavljivati nova izdanja samo radi povlacenja povijesnih podataka.
- Nakon provjerene jednokratne dopune obrisati iskljucivo privremeni izvrsni alat ili skriptu (ako je stvorena); ne brisati spremljene korisnicke podatke, potvrdne zapise, minimalne dokaze ni redovni MCP. Ako je posao proveden izravno u privremenoj sesiji bez datoteke, zatvaranje sesije dovoljno je. Ne ostavljati zakazivanje niti trajno instaliranu dopunu.
- Redovni MCP refresh (programski kod, registrirani poslovi, raspored i ugovor osvjezavanja) zasticen je dio Studija. Ne mijenjati ga radi drugih popravaka ili povijesne dopune. Posebno korisnicko odobrenje traziti za svaku konkretnu promjenu tog radnika; opce odobrenje drugih popravaka ili objave ne daje odobrenje za promjenu radnika. Privremena pauza i vracanje u izvorno stanje nisu dozvola za njegovu trajnu izmjenu.

## Izmjene

### 2026-12-31 | AI recepti, Analiza, ikona i dnevnik

- AiRecipeChat i nutrition/ai_chat.py vežu razgovore na potvrđene prijedloge. Dvije nove tablice čuvaju veze s pregledima i odabrane preferencije. Prije slanja bira se kontekst i provjerava revizija. Provjereni nastavak na drugom uređaju, sukob, prekid mreže i migracija na kopiji. Ugovor je u `AI_RECEPTI.md`. Pri obnovi kartice položaj se vraća jednom kad razgovor bude spreman. Fokus se premješta na zadnji odgovor samo pri izboru iz Povijesti.
- Detail čuva visinu karte. Basemap zadržava podlogu iste aktivnosti pri prekidu i nudi ponovni pokušaj. RunPager daje tri načina listanja i izravan odabir. Pregled zadržava pokazatelje i prečace. run-insights.spec.ts provjerava prekid, oporavak, promjenu trčanja, dodir i tipkovnicu.
- Četiri ikone nastaju iz public/icons/garmin-studio.svg. Provjereni nadogradnja, rad bez veze i povrat nakon svake djelomične zamjene datoteka.
- U WebKitu se dnevnik vraćao na početak usred klika. dashboardViews i styles.css zadržavaju položaj gumba „Dodaj unos”, „Detalji unosa” i postavki. nutrition-quick-log i nutrition-planned-day simuliraju ponovni skok do sidra prije otpuštanja.
- Na datum planiranog obroka app.py i nutrition/service.py koriste verziju plana i postojeće transakcije. test_nutrition_day_rollover.py provjerava manjak bez minusa, ispravak, poništavanje, istodobnu potvrdu i nastavak nakon prekida. Pripremljeni obrok skida samo gotove porcije. Za sva jela ignoreDiaryStockShortages upravlja upozorenjem, detaljima i najavom čitaču. Manjak ne sprečava potvrdu. MCP nije mijenjan.
- Aktivirano 1. 1. 2027. kao GPS-20261231-ai-recipes-01. Ciklus 29 prošao je 2014/2014 i po 492 prikaza prije i poslije objave. Fizički mobitel i pravi AI poziv nisu provjereni. Pojedinosti u gps-ai-recepti-razgovori-20261231.### 2026-12-31 | Studio P2
- Analiza trčanja učitava osnovni popis prije zahtjevnih filtara. Samo brojači potpune provjere ostaju u memoriji procesa. Potpis provjerava opseg, aktivnost, datoteke i profil. Usporediti sva polja prethodnog i novog odgovora, zatim provjeriti ponovnu izradu nakon promjene izvora. Izmjena druge aktivnosti ili nastavak dnevnog sažetka više ne ponavljaju dohvat uvjeta.
- Otvoreni alati provjeravaju oznaku promjene nakon dovršenog ciklusa i čuvaju korisnikove unose. U testu promijeniti izvor dok stari odgovor još putuje, pa zasebno provjeriti naknadni Recovery Time. Dodatni izvori u REVISION_ONLY ne prijavljuju interes za novi dohvat. Nema izmjene ritma, ograničenja ni prioriteta radnika.
- Obje teme koriste lokalni DM Sans, zasebne boje i zajedničku hijerarhiju. Provjeriti promjenu teme uz aktivan graf i kartu te dodir na izravnoj poveznici u mobilnom WebKitu. Poslije zadnjeg čistog ciklusa ponoviti snimanje svih odredišta uz provjere mrežnih odgovora, teksta i kontrasta. Usporediti slike i potvrditi stvarne interakcije u pregledniku.
- GPS-20261231-studio-p2-01 aktiviran nakon 1 067 provjera. U GPS-20261231-run-meals-01 dashboardViews.ts umeće panele prije oznake ili na kraj ako je nema. Provjereno u obje teme na obje adrese. APP_SHELL.md, studio-theme.spec.ts i gps-run-analysis-cleanup-20261230.

### 2026-12-31 | Dohvat novog trčanja
- GPS-20261231-run-meals-01. mcp_activity_refresh učitava katalog i nedostajuće podatke jednog trčanja u jednom poslu. Potvrditi račun, izvor i rezervaciju pri nastavku. gps_private čuva red. local_mcp_refresh, mcp_refresh_jobs i mcp_endurance koriste 4 s za potvrđeno pojedinačno čitanje, 30 s za složeno. RefreshIndicator i toolFreshness osvježavaju aktivnost prije završetka ciklusa.
- Istih 14 probnih poslova 182 → 91 s, trčanje s GPS-om 8 → 1 prolaz. Uz sintetičke odgovore oko 20 s. Provjereni pogrešan račun i odbijanje. test_mcp_run_ready, test_mcp_refresh_pacing, run-insights.spec.ts, RUN_ANALYSIS_V2.md.

- garmin_mcp_source ponavlja samo zamjenu zapisa nakon kratke blokade na Windowsu. Trajna blokada čuva zaštitu. test_mcp_source_guard.
- mcp_activity_details uz ponovljen početak i 1–2 s bez uzorka traži potpun niz 1 Hz i jednake zbrojeve. Vrijeme sesije ne dodaje uzorke. test_mcp13_activity_fit. mcp13-ui-revisions.spec.ts čeka stvaran broj uzoraka prije odabira.
- run_duel i run_similarity koriste izvorne dionice. Usporediti oba smjera i uz sam vjetar. Grafovi odvajaju prosjek i uzorke. Puls navodi izvor zona ili razlog izostanka. dashboardViews i training.css čuvaju odabir od prelaska pokazivača do klika i vidljivost nakon Taba. run-conditions.spec.ts i run-conditions-fixture.ts.

### 2026-12-31 | Prethodni obroci
- PreviousMeals, nutrition/models.py i service.py skaliraju izvorne kalorije. Odabir i izostavljeni ID-jevi jednom pokrivaju obrok. Samo odabrano mijenja zalihe. test_eaten_recipe_repeat i nutrition-quick-log.spec.ts provjeravaju povijest, zalihe, izračun i ponovljeni zahtjev. Ukupno 1720 provjera bez grešaka i 492 kombinacije prikaza. gps-prethodni-obroci-20261231.

### 2026-12-30 | Analiza trčanja
- GPS-20261230-run-recovery-01 objavljen i provjeren na obje adrese. run_recovery_time koristi jednoznačno očitanje nakon vježbe do 120 s iz mcp_health_metrics. Laps odvaja redni broj od osi, Puls označava FIT zone. studioDesign povezuje teme. Arhiva, Python, Node, Svelte, build i E2E. Vidi gps-run-analysis-cleanup-20261230.
- GPS-20261230-run-clean-01 objavljen. RunAnalysis čuva raspon kroz četiri kartice i dohvaća vjetar jednom. Svelte, build, tri preglednika i obje adrese. Vidi gps-run-analysis-cleanup-20261230.
- GPS-20261230-run-wind-01 objavljen. run_local_weather spaja FIT i GPS po UTC, run_queue obnavlja vrijeme bez promjene MCP-a. Vjetar po km uz 95 % pokrića. Dopuna, 163 Python, 8 Node, Svelte, build i 78 E2E. Vidi gps-run-sauna-20261230.
- GPS-20261230-run-sauna-01 i GPS-20261230-laps-mobile-01 objavljeni. Profil, kapacitet, saldo 7+ dana, puls/RPE, teme, mobilni Laps, kontinuitet saune i graf studije. Testovi, build, E2E, pikseli i obje adrese. Vidi gps-run-sauna-20261230.
- GPS-20261230-run-series-01 objavljen. run_insights_api i run_insights_fit vežu sažetak i profil. MCP čita četiri polja dinamike. Kod ponovljenog početka provjeri rubne uzorke, trajanje i duljinu. 155 Python, 6 FIT, 19 Node, 72 E2E. Vidi gps-activity-overview-20261228.
- GPS-20261230-watch-laps-01 objavljen. get_activity_splits, profil i zbrojevi. run_insights_api i Laps odvajaju neusklađene dionice od karte i izračuna. Cijeli katalog, usporedbe i 202 testa.
- GPS-20261230-run-analysis-01 objavljen (eafd7915). RunAnalysis, OSM, grafovi i dionice. API provjerava profil, ID, datum i sport. 181 E2E i obje adrese. Vidi gps-activity-overview-20261228.

### 2026-12-29 | Privatne GPS putanje

- GPS-20261229-activity-gps-01 razdvaja spremljenu putanju, potvrđen izostanak GPS-a i nedostupan zapis. Lokalni čitač provjerava pripadnost računu i bazi. Svježe aktivnosti obrađuje redovni radnik. [Metoda i provjere](gps-metode-razvoja-putanje-29.md).

### Ranije metode i dokazi

Arhive u repozitoriju i privatnom Wikiju imaju jednake nazive i sadržaj.

- [Prve optimizacije, provjere i revizije od 23. prosinca](gps-metode-razvoja-studio-23.md)
- [R3 i R6, podrijetlo, transakcije i transport](gps-metode-razvoja-r3-prvi.md)
- [R3, redoslijed i životni ciklus u R7 i R8](gps-metode-razvoja-r3-drugi.md)
- [MCP-01 i MCP-02, lokalni izvori i identitet](gps-metode-razvoja-mcp-01-02.md)
- [MCP-03 i MCP-04, izvorne serije i ritam](gps-metode-razvoja-mcp-03-04.md)
- [MCP-05 do MCP-10, pasivna čitanja i potvrde](gps-metode-razvoja-mcp-05-10.md)
- [Dopuna sna, Prehrana i jedinstveni dizajn 24. i 25. prosinca](gps-metode-razvoja-studio-24-25.md)

- [Frontend, lokalni MCP i ranije dopune od 24. i 25. prosinca](gps-metode-razvoja-frontend-mcp13-25.md)
- [Profil, trendovi, prehrana i osvježavanje od 25. i 26. prosinca](gps-metode-razvoja-profil-25-26.md)

- [Povijest osobnih rekorda u trčanju i provjere od 26. prosinca](gps-metode-razvoja-rekordi-26.md)
- [Prehrana, mirovanje prethodnog dana i Race Predictor od 27. prosinca](gps-metode-razvoja-prehrana-race-27.md)
- [Osobni rekordi, Overview i sinkronizacija od 28. prosinca](gps-metode-razvoja-28.md)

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

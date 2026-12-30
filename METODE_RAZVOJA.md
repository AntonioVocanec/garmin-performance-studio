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

### 2026-12-30 | Analiza trčanja
- GPS-20261230-run-clean-01 objavljen. RunAnalysis čuva raspon kroz četiri kartice i dohvaća vjetar jednom. Svelte, build, tri preglednika i obje adrese. Vidi gps-run-analysis-cleanup-20261230.
- GPS-20261230-run-wind-01 objavljen. run_local_weather spaja FIT i GPS po UTC, run_queue obnavlja vrijeme bez promjene MCP-a. Uvjeti prikazuju vjetar po km uz 95 % pokrića. Provjereni stvarna dopuna, 163 Python, 8 Node, Svelte, build i 78 E2E. Vidi gps-run-sauna-20261230.
- GPS-20261230-run-sauna-01. Profil, kapacitet, saldo 7+ dana, puls/RPE i teme. GPS-20261230-laps-mobile-01 aktivan. Laps na mobitelu, kontinuitet saune i zaseban graf studije. Prošli testovi, build, E2E, usporedba piksela na računalu i obje adrese. Vidi gps-run-sauna-20261230.
- GPS-20261230-run-series-01 aktivan nakon 155 Python, 6 binarnih FIT, 19 Node i 72 E2E provjere. run_insights_api i run_insights_fit vežu sažetak i profil. MCP čita četiri dodatna polja dinamike. Kod ponovljenog početka provjeri rubne uzorke, trajanje i duljinu. Vidi gps-activity-overview-20261228.
- Dionice sata. Jednokratni get_activity_splits, provjera profila i zbrojeva. run_insights_api i Laps odvajaju neusklađene dionice od karte i izračuna. Provjeren cijeli katalog i 202 testa. GPS-20261230-watch-laps-01 aktivan na obje adrese, provjeren prikaz i usporedbe.
- GPS-20261230-run-analysis-01 objavljen. RunAnalysis i analytics/insights povezuju grafove, lokalni OSM i dionice. run_insights_api i run_insights_catalog provjeravaju profil, ID, datum i sport. Potvrđene sve lokalne rute, formule, 181 scenarij u tri preglednika i obje adrese. Git eafd7915 na gps/unified-profile-20261225. Detalji u gps-activity-overview-20261228.

### 2026-12-29 | Aktivnosti svih sportova | Privatne GPS putanje

- Sažeci aktivnosti i intervali nisu sadržavali koordinate. Jednokratni posao koristio je potvrđeni račun i postojeći MCP nakon dovršenog ciklusa. Izvorni popis s oznakom `hasPolyline` pokrio je cijelu lokalnu bazu i starije aktivnosti. Potvrđena je cjelovitost punih putanja s vremenom svake točke te zasebno evidentiran izostanak GPS-a. Dopuna je završila unutar šest sati. Privremeni izvršni alat uklonjen je nakon provjere, bez promjene redovnih ograničenja.
- `garmin_mcp_source.py` i `studio_analytics/mcp_gps_companion_contract.py` registriraju `get_studio_gps_catalogue` i `get_studio_activity_gps`. Ugovor vraća sažetak s dostupnošću bez koordinata. Preuzimanje pune rezolucije koristi jedan izvorni poziv i po potrebi lokalne nastavke. Potvrđena odsutnost ne troši zahtjev za putanju. Nepoznata dostupnost razlikuje se od potvrđenog izostanka i tehničke pogreške.
- `studio_analytics/mcp_activity_refresh.py` koristi redovni posao recent_activity. Sažetak ima prednost, zatim GPS i detalji. Red traje preko restarta i granice dvaju dana. Svježe stranice imaju prednost pred provjerom naknadnih uvoza koja najviše jednom na sat koristi slobodan termin za jednu stariju stranicu. Zadržani su ograničenje od 256 rezervacija na dan UTC i razmak 337,5 sekundi. GPS nije obvezna dnevna mjera. `studio_analytics/gps_private.py` pohranjuje provjerene zapise u privatnu mapu activity-gps-v1 uz vezu računa i baze, kompresiju, kontrolni zbroj i atomsku zamjenu. Čitanje prije rezervacije sprečava dvostruki dohvat. Nema izlaganja koordinata kroz HTTP.
- Aktivno GPS-20261229-activity-gps-01. Prošla su 462 testa MCP-a uključujući osam integracijskih za GPS, devet testova privatne pohrane i ugovora, 14 provjera svježine i 20 testova objave. Obje adrese potvrdile su svih 221 datoteku i isti API. Potvrđena su 43 alata, 29 redovnih poslova i sačuvane datoteke za povrat. Prvi redovni katalog nakon objave potvrđen je jednim pozivom bez ponovnog dohvata spremljenih putanja. Obrada nove aktivnosti provjerena je na sintetičkim primjerima. Detalji u gps-activity-gps-20261228.

### 2026-12-28 | Osobni rekordi | Virtualna vožnja i ciljevi bez vezane aktivnosti

- `studio_analytics/mcp_profile_companion_contract.py` provjerava i čuva `virtual_ride` za tip 10. Kod tipova 12–16 bez discipline samo cjelobrojna nula u identifikatoru aktivnosti znači da veza ne postoji. Identifikator rekorda i dalje mora biti pozitivan. Za tjedni niz bez vezane aktivnosti (tip 16) prihvaća se izričita brojčana nula. Nedostajuće vrijednosti, negativne vrijednosti i nevaljani datumi ostaju odbijeni.
- Odvojena provjera preko instaliranog MCP-a nakon ciklusa vraćala je samo vrste polja i razloge odbacivanja. Nije spremala vrijednosti u arhivu. Isti provjereni ugovor primijenjen je u Studiju i MCP-u uz obnovu povezanih kontrolnih sažetaka. Raspored, broj registriranih alata i pravila pristupa ostali su isti.
- Aktivno GPS-20261228-record-coverage-01. Prošla su 182 testa aplikacije i 20 testova objave. Sintetička provjera svih 15 tipova iz primjera pokriva ponovljeno čitanje, odvajanje šest trkačkih disciplina, provjere identiteta i razlikovanje nule od nedostajuće vrijednosti. Izdanje je potvrđeno na obje adrese, uz zadržane prethodne datoteke za sigurnosni povrat.

### 2026-12-28 | Overview aktivnosti

- Prototip Overview i Spojeno/ pred ugradnjom. Model 4.3.x usporediti u jednakim razdobljima, odvojiti precizne i prikazane ulaze, izvore pulsa, vrijeme mjerača i potvrđenu kadencu. studio/izvoz.py i RunAnalysis vežu ID, datum i podtip, najmanje 95 % pokrića km ne potvrđuje trasu. Provjereni parovi izvora, dvostruki izračun, 14 izvornih i 60 spojenih scenarija.
- 29.–30.12. gps_view.py koristi gps_private.read za potvrđeni profil i bazu. U popisu status, detalj ima relativnu geometriju, odvojeno GPS vrijeme i lokalni hrvatski OSM u Basemap.svelte. intensity.ts bira izvor pulsa, tempa i snage zasebno, čuva praznine i označava GPS procjenu. Provjerene rute, izračuni i rad bez vanjskih zahtjeva u tri preglednika, Svelte i Vite. Vidi gps-activity-overview-20261228.

### 2026-12-28 | Sinkronizacija osobnih rekorda i ekonomije trčanja

- `studio_analytics/mcp_profile_extra.py` sada razlikuje vrijeme uspješnog dohvata od promjene rezultata. Prihvaćeni djelomični odgovor zadržava oznaku nepotpune pokrivenosti i kad se sadržaj ne promijeni. Prazan djelomični odgovor, nestanak ranije zastupljene discipline ili manji broj zapisa za neki tip ne mogu isprazniti kartice. Potpuna snimka ostaje zaštićena. Potvrđena praznina i povijest ostaju zasebne.
- `studio_analytics/mcp_running_economy.py` bilježi provjeru trodnevnog razdoblja bez upotrebljivih mjerenja odvojeno od neuspjelog dohvata. Zadržava razmak od 30 minuta za prazno razdoblje. Datum mjerenja dolazi samo iz provjerenog retka, a vrijeme dohvata iz MCP odgovora. Čuvaju se dosadašnje vrijednosti, provjere vlasnika i ograničenja poziva.
- Aktivno GPS-20261228-records-economy-01. Prošlo je 160 testova, uključujući 1.008 simuliranih ciklusa s najviše jednim aktivnim zahtjevom, te 20 testova objave. Službeni postupak na obje adrese potvrdio je istih 221 datoteku i jednake zapise profila prije i nakon restarta. Nema promjene sučelja, ugovora instaliranog MCP-a ni sheme pohrane.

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

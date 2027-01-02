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

### 2027-01-02 | OTKOR, sučelje, radar, lokalna mjerenja i San

- P3 je ujednačio tipografiju, zaobljenja i boje kroz studioPalette.css, charts.ts i plots.js. Obavijesti Treninga koriste zajednički stil bez ukrasnih pruga. Kalendar Prehrane na uskom zaslonu stavlja tjedni podatak ispod datuma. Oprema u training/navigation.js odvaja aktivne, umirovljene i nepoznate stavke uz pretragu i tipkovnicu.
- WeatherRadar.svelte i radarForecast.ts koriste istu paletu, prozirnost i legendu za snimke i prognozu. Pretvorba intenziteta služi samo boji. Ne mijenjati količine, vremena ili oznaku izvora. V1Weather zadržava visinu satne prognoze i dok se podaci učitavaju.
- LiveReadiness i HillLive biraju novija datirana očitanja, a detaljne stare izvještaje prikazuju zasebno. Health Status i Spremnost dobivaju latestFetchedAt iz mcp_health_metrics.py i mcp_profile_extra.py. Za pokrivenost ostaje stariji fetchedAt. Nema promjene MCP radnika.
- U app.py i sleep_ai.py pregled prije slanja mora proći zaštitu iz private_history_requests.py, uključenu i u instalaciju. San čuva samo posljednji uspješan odgovor po provjerenom profilu i datumu u privatnoj arhivi. Promjena sadržaja mjerenja označava ga starijim. Za slanje je uvijek potrebna nova potvrda. Otvaranje spremljenog rezultata ne traži ključ ni novi poziv. Ugovor dnevnog prikaza obuhvaća savedInterpretation ili na pogrešci interpretationUnavailable.
- GPS-20270102-p3-01 aktiviran preko GPS-20270101-webkit-rail-03. Prošlo je 1.059 provjera, 20 provjera objave i dva kruga rada s 301 scenarijem, 564 kombinacije prikaza te 756 snimki po krugu. Posebno provjereni odgođena prognoza, ponovno otvaranje noći i neuspješna zamjena. Testovi vanjskog AI poziva koriste probne odgovore. Fizički mobitel i čitač zaslona nisu provjereni.
- Razvojne alate birati prema zadatku i izričitoj želji korisnika. Svelte pomaže pri radu s komponentama, Impeccable pri dizajnu i pristupačnosti, Chrome DevTools MCP pri analizi rada preglednika u izdvojenom profilu s probnim podacima, a Superpowers pri traženju uzroka i provjeri izmjena. Projektni testovi i Playwright pokrivaju ponovljive scenarije, uključujući WebKit i Firefox. Ovi razvojni alati ne mijenjaju Garminov MCP ni ovisnosti aplikacije.

### 2027-01-01 | Povratak na Pregled i prvi pritisak na prečac

- U Treningu je WebKit prijavljivao petlju pri povratku na Pregled. Promatranje visine prostora sada je vezano uz premještanje prečaca u računalni izbornik. Kad ga napuste, promatranje se prekida. Izvor je frontend/src/training/navigation.js.
- Pri sporom pokretanju Pregleda prečac Tijek pomicao se oko 53 px pri dolasku stilova i dvaju gumba. Na istim koordinatama otpuštanje je pogodilo Ciljeve. U frontend/src/styles.css red ostaje rezerviran dok se prečaci i gumbi zajedno ne prikažu. Nema vremenske odgode ni presretanja korisnikova klika.
- U tests/e2e/run-insights.spec.ts prolaz s uključenim animacijama provjerava dodir Karte, kartice, povratak i prijelaze preko 1.040 px. Test usporenog učitavanja zadržava modul Pregleda te provjerava prečace i prelazak u Trening za vrijeme čekanja. Položaj pritiska i otpuštanja uspoređuje se na istom prozoru uz kontrolirano kašnjenje modula.
- Statički objavljeno kao GPS-20270101-webkit-rail-03 bez ponovnog pokretanja. Potvrđena je ista instanca na objema adresama i redovna sinkronizacija. Prije objave prošla je 961 provjera i 20 testova objave. Na objavljenoj verziji prošlo je 260 interaktivnih scenarija, 564 kombinacije prikaza te 39 provjera navigacije i odgođenih odgovora. Tek zatim pregledano je 696 snimki za 48 prikaza s probnim podacima u obje teme. U završenom ciklusu nije bilo pogrešaka, preskakanja ni ponavljanja testova. Mobilne širine ispitane su u preglednicima na računalu. Fizički uređaji i čitač zaslona nisu ispitani.

### 2027-01-01 | Prečaci Analize i provjera cijelog OTKOR-a

- U `dashboardViews.ts` izravni ulaz u Analizu u WebKitu mogao je ostaviti fokus na karti ili grafu, ali vratiti prikaz na početak. Pri predaji fokusa unutar Tijeka trčanja primijeni novi odmak sidra prije završetka događaja. Prečace pri promjeni prikaza uskladi prema sadržaju, vidljivosti i učitanim fontovima. Praćenje dimenzija premještene trake znalo je javiti petlju u WebKitu.
- U `tests/e2e/run-insights.spec.ts` nakon prvog klika ili dodira pričekaj dva iscrtavanja prije očitanja položaja. Rano mjerenje može prikriti povratak na početak. Provjeri i fokus te prelazak na Tijek dana. `navigation-tablist-native-back-forward.spec.ts` očekuje da End odabere Moj profil. U `mcp-studio-refresh.spec.ts` veži probnu reviziju za početak zahtjeva i pričekaj oba dovršena odgovora Prehrane prije i nakon promjene.
- Aktivirano GPS-20270101-webkit-nav-01 bez restarta. Prošlo je 955 provjera, 20 testova objave, zatim 260 interaktivnih scenarija, 564 kombinacije prikaza i 9 provjera s odgođenim odgovorima. Oba pristupa poslužuju isti paket. U dodatnom nizu od 24 prolaza fokus i odredište ostali su vidljivi. Tri su mobilna prolaza prijavila odvojenu pogrešku pri povratku na Pregled, povezanu s praćenjem visine sadržaja za računalni izbornik. Zabilježena je i na prethodnom izdanju pa taj ciklus nije prihvaćen. Fizički uređaji i čitač zaslona nisu ispitani.

### 2027-01-01 | Pregled, San, oporavak i energija

- [Jutarnja provjera i povratak aplikacije, San i Sleep Coach, naziv OTKOR, prognoza oborina, osobni cilj i prsten održavanja](gps-metode-razvoja-studio-20270101.md).

### 2026-12-31 | AI recepti, Analiza i Prehrana

- [Povijest razgovora, karta, dnevnik, brzi dohvat i prethodni obroci](gps-metode-razvoja-studio-31.md).

### 2026-12-30 | Analiza trčanja

- [Dionice, FIT, oporavak, uvjeti i prikaz](gps-metode-razvoja-analiza-30.md).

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

### OTKOR · MCP i Energija (2. 1. 2027.)

- Ocjenu uspona u mcp_hill_refresh i hill_dated_archive mijenjati samo potpunom revizijom istog izvora uz provjeru stanja prije poziva. U mcp_activity_refresh usporediti jedan neprekinuti napor sa sažetkom, a u mcp_activity_details provjeriti svaku sekundu sobne vožnje kod ponovljenog vremena početka.
- U mcp_profile_companion_contract i mcp_profile_extra zadržati izvorni datum, a oznaku odgovora FIT-a provjeriti nakon čitanja, uz istu sesiju i račun. EnergySummary odvaja mirovanje i aktivnost od prilagodbe cilja. U WebKitu provjeriti pritisak i otpuštanje na istom gumbu grafa aktivnosti i Hill Scorea.
- GPS-20270102-mcp-energy-01 objavljen i provjeren. Prošlo je 1.105 testova i 330 scenarija. U redovnom ciklusu sva tri posla uspješna, bez odgoda. Datum starijeg mjerenja ostaje vidljiv.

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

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

### 2026-12-25 | Frontend i redoslijed MCP‑12 | aktivirano

- Nastavak nakon izričitog odobrenja izmjene pozadinskog radnika. U aplikaciji jedini izvor novih Garminovih podataka je instalirani MCP klijent. app.py, server.py i mcp_rich_passive.py daju lokalnom GET-u samo vlasnički provjerene dostupne podatke, i pri praznoj predmemoriji. mcp_profile_refresh.py sprema samo potrebna polja, uz rok 24 h za postavke i 1 h za utrke i sastav tijela. U proširenoj konfiguraciji 21 → 24 registrirana posla. Nema izmjena prijave, SQLite sheme ni rasporeda od 600 s.
- local_mcp_refresh.py i mcp_tool_freshness.py privremeno pamte interes iz dopuštene grupe. Preslagivanje samo dospjelih poslova, najstariji nakon dva preskakanja, preduvjeti prije detalja kada su oba spremna, bez zaobilaženja odgoda i bez pokretanja ciklusa iz prikaza. U testu 24 jednako spremna posla s razmakom 30 s, VO₂ sa 660 s na početak ciklusa. Testovi prioriteta 11/11. Ne tumačiti kao brzinu živog Garmina.
- toolFreshness.ts prati reviziju na početku lokalnog čitanja, odabir alata, datum, povrat nakon prekida i aktivne uređivače. ECG odabir se čuva samo za isti profil, identifikator i datum. Svelte catalogRows prikazuje sve nazive, radnje i opomene, a ostale detalje približavanjem zaslonu ili fokusom. Kalendar štiti ponovno otvaranje. Navigacija treninga učitava se odvojeno od dnevnika. Android ×4, Prehrana u 10 parova 885 → 852 ms, 750 namirnica 2.379 → 1.458 ms, pretraga 234 → 130 ms. Vraćanje popisa traje 427 ms.
- QA koristi izolirane baze za promjenjive profile i arhive. Čekati potvrđeni datum i završetak asinkrone radnje. Stavku pronaći po identitetu. Ne mijenjati zajedničku testnu datoteku dok radnici izvode provjere. Put do instaliranog interpretera odrediti prije izolacije LOCALAPPDATA i ne pokretati py za ponovni odabir iz privremene mape. Razlikovati DOM i slušatelje, kompilirani kod i ukupni JS heap. U 600 ponavljanja 8.525 čvorova i 466 slušatelja na oba kraja. Ukupni heap raste, bez JIT-a od 120. do 600. ciklusa razlika je 6.768 B.
- Svelte 0/0, Node 204/204, Python 2.043/2.043, izdavanje 20/20. Chromium 2.251 odmah i 1 nakon ponavljanja od 2.252, bez preskakanja. Povrat fokusa profila prošao je i 10/10 zasebnih ponavljanja, uzrok povremenog pada nije potvrđen. Tri preglednika 54/54. Prikaz 21 par s jednakim provjerenim položajima. Provjereno u izolaciji. GPS-20261225-frontend-02 aktiviran je 25.12. u 11:17:29 CET. Potpuni inventar, osobni rekordi i dio izvornih podataka ostaju ograničeni mogućnostima MCP-a. Detalji u FRONTEND_PERFORMANCE_1_0.md i gps-frontend-performance-20261225. Prvi statički kandidat ostaje samo povijesna referenca.
- Objava kroz production_publish.py nakon provjerenog mirovanja, uz odobreni restart i povrat. Na obje adrese potvrđeno po 216 resursa, revalidacija 304, API i identitet izdanja. Potvrđena evidencija i Wiki. Povrat nije bio potreban. Prvi redovni ciklus od 11:27:17 do najkasnije 11:33:26 potvrđen pasivnim GET-om i usporedbom rokova. Od 24 posla 19 primilo podatke, tri dala prazan rezultat, jedan je odgođen, jedan još nije dospio. Tri nova posla primila su podatke. Bez neuspjelih ili blokiranih poslova, zaštita clear.

### 2026-12-25 | Frontend Performance & Architecture 1.0

- Polazište je GPS-20261225-ui-unified-01. U izdvojenoj kopiji odvojeni su ulazi Pregleda i Laboratorija te dodatni prikazi Prehrane. Svelte kartice, poruka neuspjelog učitavanja, izbor PDF-a i zajedničke radnje kataloga čuvaju fokus i korisničke izbore. Raniji odabir PDF-a i arhivska revizija dok se modul učitava provjereni su odvojeno od odgovora za dan.
- U lib/api.ts i dailyNutritionCache.ts dijele se dopuštena istodobna čitanja uz zasebno odustajanje. Za ručni ciklus obnavlja se odgovarajući datum, a povratak u zalihe ne smije povući podatke drugih prikaza. ECharts koristi isto platno pri promjeni razdoblja i otpušta instancu pri zatvaranju provjerenih alata. Nema smanjenja broja stvarnih mjerenja.
- Nova metoda uspoređuje istovjetne označene pakete uz provjeru svakog HTTP odgovora, iste simulirane ulaze i stanje predmemorije. Izlaz ponovno pokrenutog builda ne zamjenjuje provjereni paket. Snimke se uspoređuju pri istom položaju uz zasebnu provjeru izvornog pomaka. Očitavanje datuma tek nakon nestanka početne poruke i potvrde vrijednosti. Kod dugog rada uspoređivati iste faze ciklusa, aktivne slušatelje, otvorena platna, zahtjeve i odvojeno rast zbog automatizacije unosa.
- Učinak optimizacije provjeriti na punom popisu bez skrivanja nedostupnih redaka. Svježina dnevnika i završetak asinkronog prikaza aktivnosti imaju zasebne provjere. Mrežna pogreška ne smije ostaviti staru aktivnost. Mjerenje u više preglednika i ponavljanje različitih padova na svježoj bazi ne briše prvi nalaz.
- Kandidat GPS-20261225-frontend-01 pripremljen za pregled bez aktivacije. Vite i Svelte provjereni, Node 204/204, postupak izdavanja 20/20. Python 2.029 s 15 početnih odstupanja i šest ponovljivih na obje verzije. Playwright kontrola 2.225, kandidat 2.241 s 366 padova, 361 zajednički. Pet razlika na štetu kandidata prošlo je u ciljanim provjerama. Svih 16 novih scenarija prolazi u tri preglednika. Otvoreni su stabilnost memorije u dugom radu, fizički uređaj te neobjašnjeni raniji padovi.
- Ograničenja su dokumentirana u FRONTEND_PERFORMANCE_1_0.md i privatnom zapisu gps-frontend-performance-20261225. Nema zahvata u MCP-12, raspored, bazu ili poslovne izračune. Potpuna zabrana postojećih rezervnih Garmin dohvaćanja traži zasebno odobrenje za poslužitelj.

### Ranije metode i dokazi

Arhive u repozitoriju i privatnom Wikiju imaju jednake nazive i sadržaj.

- [Prve optimizacije, provjere i revizije od 23. prosinca](gps-metode-razvoja-studio-23.md)
- [R3 i R6, podrijetlo, transakcije i transport](gps-metode-razvoja-r3-prvi.md)
- [R3, redoslijed i životni ciklus u R7 i R8](gps-metode-razvoja-r3-drugi.md)
- [MCP-01 i MCP-02, lokalni izvori i identitet](gps-metode-razvoja-mcp-01-02.md)
- [MCP-03 i MCP-04, izvorne serije i ritam](gps-metode-razvoja-mcp-03-04.md)
- [MCP-05 do MCP-10, pasivna čitanja i potvrde](gps-metode-razvoja-mcp-05-10.md)
- [Dopuna sna, Prehrana i jedinstveni dizajn 24. i 25. prosinca](gps-metode-razvoja-studio-24-25.md)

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

## Nastavak 24.12.2026. - lokalni MCP
Metode MCP-01 i aktivni MCP-02, rezultati, pravila izvornoga datuma, lokalne pohrane, identiteta, predmemorije i sigurnosne kopije nalaze se u MCP metodama (Wiki `gps-metode-razvoja-mcp-20261224`) (gps-metode-razvoja-mcp-20261224). Cuvati nepokrivene izvore kao izricito ogranicenje.

## Nastavak MCP-03
Metode i potvrda MCP-03 (Wiki `gps-metode-razvoja-mcp03-20261224`), 24.12.2026.

## Nastavak MCP-04
Metode i potvrda MCP-04 (Wiki `gps-metode-razvoja-mcp04-20261224`), 24.12.2026.

## Nastavak MCP-05
Metode i potvrda MCP-05 (Wiki `gps-metode-razvoja-mcp05-20261224`), 24.12.2026.

## Nastavak MCP-06
Metode i potvrda MCP-06 (Wiki `gps-mcp06-cold-start-20261224`), 24.12.2026.

## Nastavak MCP-07
Metode i potvrda MCP-07 (Wiki `gps-mcp07-overview-health-20261224`), 24.12.2026.

## MCP-08 (24.12.2026.)

Jednokratna dopuna samo sest odobrenih nocnih zapisa, bez trajnog radnika. Aktivacija potvrdena, naknadni završetak evidentiran u arhivi za 24. prosinca. Metoda, testovi i ogranicenja: MCP-08 (Wiki `gps-mcp08-sleep-debt-once-20261224`).

2026-12-25: Objedinjena Prehrana, kontrolirani MCP oporavak i migracija 22 (Wiki `gps-nutrition-midnight-goal-20261225`).

### 2026-12-25 | Prehrana | Tri nacina porcioniranja
Kandidat na frontend-02: zadani broj, masa, AI prijedlog; validacija i ocuvanje AI nacrta s konkretnim odstupanjem, lokalni ispravak. 162/162 Python, 11/11 Chromium, Svelte 0/0, build. Neobjavljen; aktivna produkcija vracena, MCP-12 neizmijenjen. Wiki gps-recipe-portions-20261225.
Objava GPS-20261225-recipe-portions-01 potvrdena 12:20:59 CET: 216 resursa na svakoj adresi, 25 prethodnih runtime putova provjereno, kontrolirani restart, 24 MCP posla netaknuta, API ugovor potvrden, Wiki verified. Izvorni commit fee67d35; 162/162 Python, 11/11 Chromium, dodatna kontrola zbroja energije i ostatka.


# MCP-13 — objedinjeni lokalni Garmin izvori

Kandidat GPS-20261225-mcp13-01 na osnovi GPS-20261225-recipe-portions-01. MCP je jedini aktivni izvor novih Garmin podataka; svi prikazi čitaju lokalne arhive. Ne podiže se postojeće ograničenje aktivnosti ni zaštita od nejasnog ishoda zahtjeva. Izvorni datumi, decimalne vrijednosti i stari valjani zapisi se čuvaju. Nema izmišljanja podataka niti alternativne prijave.

## Metode
- Središnji lokalni radnik: prioriteti, odvojena potvrda izvora i potpunosti, evidencija stvarnih logičkih MCP poziva, ograničenja i lokalne revizije. Redovni period 600 s; spori ili potvrđeno nepromijenjeni ugovori imaju vlastita pravila.
- FIT: straničenje izvornog signala preko istog MCP procesa uz jedan dohvat datoteke. Sažetak i splitovi ostaju neovisni od dostupnosti uzoraka. ECG: izvorni indeksi, stranice, zaseban zapis velikog signala, bez izmišljanja očitanja.
- Dodatni ugovori: formalni dnevni Health Status, Fitness Age, osobni rekordi, detalji opreme i tjelesni podaci. Dnevna i povijesna spremanja razlikuju stvarno očitanje, potvrđeno prazno i još nepoznato.
- Dohvat nedostajućih starih datuma je ograničen dokazanim lokalnim prazninama; jednokratni izvršitelj nije dio stalnog paketa. Stalna provjera popunjava samo dospjele dokazive praznine uz zajedničku sigurnosnu kontrolu.
- Otvoreni grafovi koriste lokalnu reviziju, bez dodatnog zahtjeva Garminu i bez pomicanja odabranog datuma. Povijesni graf ne spaja crtu preko nepoznatog mjerenja.

## Provjera
Autoritativna produkcijska potvrda bit će dodana tek nakon službenog objavnog postupka i dva automatska ciklusa. Sintetički testovi ne dokazuju stvarnu dostupnost Garmin podataka, niti logički MCP poziv dokazuje broj fizičkih HTTP zahtjeva. Bez ručne zamjene aktivnog dist-a ili povrata korisničke baze.


## MCP-13 — potvrđena aktivacija 25.12.2026. 13:42:05 CET
Službeni postupak production_publish.py potvrdio GPS-20261225-mcp13-01 na lokalnoj i privatnoj HTTPS adresi (216 statičkih resursa po adresi, OpenAPI 64d5ae7aee42c65087915cb52a6ee014c29552889544e58a3fdbba5675c59cae, izvorni commit e4188dfbb9e330e11d6b740eeb0cf1fe4241d75e). Prethodni (GPS-20261225-recipe-portions-01) sačuvan za povrat. MCP konfiguracija neizmijenjena; 29 registriranih poslova; guard clear, 1730 zadržanih logičkih rezervacija. Jednokratna dopuna 56/56 potvrđeno primljena (56 povijesnih i 2 identitetska logička poziva); privremeni alat uklonjen. Wiki verified. Dva redovna ciklusa još nisu potvrđena u trenutku ovog zapisa; slijedi pasivna provjera.


## MCP-13 — završna potvrda redovnog rada 25.12.2026. 14:15 CET
Dva kompletna prirodna automatska ciklusa, bez ručnog okidanja: 13:57:08–14:04:53 (465,014 s; 17 primljeno, 3 prazno, 0 grešaka/blokada) i 14:07:08–14:14:53 (465,034 s; 16 primljeno, 3 prazno, 1 odgođeno, 0 grešaka/blokada). Oba obradila svih 20 dospjelih od 29, po 19 logičkih MCP poziva/rezervacija. Guard clear 1757–1776–1795; stvarni fizički HTTP broj nije utvrđen. 600 s između početaka, trajanje 7:45 nije ispunilo željenu brzinu <7 min; većina vremena odlazi na raspored i razmake, ne na 6,3/7,0 s izvršavanja poslova. Health Status otvoren pasivno: lokalni odgovor izmijenjen jednom, 33 uspješna čitanja, odabrani datum očuvan, 0 pogrešaka; promjena prikazanih brojki nije opažena. Arhiva 56/56 potvrđena, privremeni radnik uklonjen. Oba origin HTTP 200 i isti HTML SHA, Studio i Tunnel Running. Ne mijenjati zaštite niti radnik bez zasebnog opravdanja i odobrenja.

## AI naputci za recepte (25. prosinca 2026.)
- Izolirani kandidat: naputci su obvezni u AI nacrtu; neispunjeni dijelovi pokazuju se korisniku prije spremanja.
- Naplatni AI odgovor čuva se kao nacrt. Ispravak koraka i potvrda lokalno ne zahtijevaju novi AI poziv; postojeći recept i dnevnik ostaju zaštićeni.
- Provjere: 155/155 backend Prehrana, 8/8 ciljanih Chromium scenarija (320, 390, 1366, 1440 px), Svelte 0 pogrešaka/0 upozorenja. AI odgovori su simulirani, ne stvarno plaćeni.
- Redovni MCP-13 i Garminova autentifikacija nisu mijenjani. Aktivacija tek prema provjerenom službenom postupku.

### 2026-12-25 | Moj profil | Zajednički osobni podaci
Jedan privatni lokalni profil, odvojen od MCP radnika; zapis datuma rođenja i spola samo iz izričitog korisničkog unosa, bez izmišljanja iz stare dobne skupine. VO₂ Max razred koristi datum stvarnog mjerenja i postojeću lokalnu referencu samo kada je primjenjiva. Ručna i Garminova vaganja imaju zasebnu provenijenciju i poredak po stvarnom datumu/vremenu, bez prepisivanja izvornog zapisa; lokalna kopija profila uključuje ručnu povijest. Prehrambeni ciljevi prikazani su iz postojećeg resolvera i uređuju se isključivo u postojećem dijalogu Prehrane; novi profil ne mijenja kalorije, nutritivne snapshotove ni Garminov raspored. Jedna zajednička navigacija na svim uređajima, bez dodatnog Garmin dohvata. Izolirane provjere: 206/206 Python; novi profil i izravna navigacija testirani u Chromiumu, lokalni zapis na dva uređaja, točna dob na granici rođendana i razlikovanje starih datuma. Službena produkcijska provjera izvodi se zasebno. Wiki `gps-unified-profile-20261225`.

### 2026-12-25 | Moj profil i Napredak | Fitness Age, BMI i potvrđeno opterećenje
Fitness Age se čita iz vlasnički provjerene lokalne MCP povijesti ili stvarnog datiranog dnevnog detalja, bez dodatnog dohvata; izvorna preciznost ostaje u pohrani, prikaz dobi, ostvarive dobi i razlike koristi cijele godine. BMI je lokalni izračun najnovije valjane mase iz profila i visine; nepoznata vrijednost ostaje prazna. Referentni raspon odraslih 20+ (18,5 do manje od 25 kg/m²; CDC https://www.cdc.gov/bmi/adult-calculator/bmi-categories.html), dostupan pokazivačem, tipkovnicom i dodirom; ne predstavlja dijagnozu ni automatsku promjenu cilja. Kartice zbroja svih/ostalih aktivnosti i prosjeka prethodna 3 tjedna koriste točno potvrđeni lokalni prozor, ne globalnu oznaku djelomične povijesti; nepoznata mjerenja ne pretvaraju se u nulu. Testovi: 33/33 Python, 7/7 Node, 12/12 Chromium i Svelte check bez grešaka; potvrđen identičan OpenAPI. Produkcijska aktivacija slijedi odvojeno; redovni MCP netaknut. Wiki gps-unified-profile-20261225.

### 2026-12-25 | Pulse Ox, Training Readiness i oprema
Uklonjen iskljucivo scenarij simulacije uspona i svi ulazi u njega, ukljucujuci prazno stanje; stvarna mjerenja, visina, tablica i navigacija razdoblja ocuvani. Spremnost: lokalna mjerenja i gumb osvjezavanja u jednom kompaktnom redu (statusi i dostupnost ostaju), provjereni 320/390/1366 px. Oprema: izravne odvojene grupe aktivne/umirovljene, nepoznati status odvojen, datum samo ako je izvorno prisutan. Prag istrosenosti ne mijenja Garmin status; tocan zbroj na sucelju i backendu. Testovi: Svelte 0/0, build, 29 Python, 22 Node, 50/52 prvi Chromium prolaz (2 pogreske testnog selektora s dijakritikom; nakon ispravka 2/2). Redovni MCP i povijest netaknuti. Produkcija ce biti potvrdena sluzbenom objavom. Wiki gps-pulse-readiness-gear-20261225.

### 2026-12-25 | Race Predictor | Datirane procjene
Postojeci satni profil_race poziv i raspored ostaju; arhivira se prijasnja i nova stvarno datirana procjena bez dodatnog redovnog poziva, isti vlasnik i izvor, bez spajanja proturjecnih redaka ili izmisljanja datuma. Jedan posebno odobren MCP companion raspon od najvise 90 dana kroz postojecu autentifikaciju; trajni radnik ne izvrsava povijesnu dopunu. Pasivni profil izbacuje potvrdene dnevne procjene, graf i tablica za 5 km, 10 km, HM i maraton 7/28/90 dana; nepoznata vrijednost ostaje prazna. Izolirane provjere 47/47 Python (ukljucujuci regresiju opreme), 3/3 Node, 15/15 integrirani Chromium, 27/27 odvojena UI provjera Chrome/Firefox/WebKit, Svelte 0/0, build, OpenAPI nepromijenjen. Jednokratni runner 5/5 sinteticke provjere bez stvarnog dohvata; stvarni rezultat i produkcija zapisuju se zasebno. Wiki gps-race-predictor-history-20261225.

### 2026-12-25 | Produkcijska potvrda Race Predictor i prethodne tri dorade
Pulse Ox/Spremnost/Oprema GPS-20261225-pulse-readiness-gear-01 aktivan 18:13:04 CET, commit 2b66ae16ea9d59a66786b1c6885a1f35791179f0, stvarni preglednik 390/1366 potvrdio sve tri dorade. Race Predictor GPS-20261225-race-history-01 aktivan 18:18:07 CET, commit 51713102276cc2032c42bdeecca2981b17db58bb, 219 resursa po adresi, OpenAPI identican i Wiki verified, Git push potvrdjen. Jednokratni stvarni MCP raspon 27.09.–25.12.2026.: 1 logicki povijesni i 2 identitetska poziva, 90/90 stvarno spremljenih dana i sva cetiri polja, sesija uredno zatvorena. Guard clear; 2110 -> 2113 logicke rezervacije. Privremeni alat uklonjen poslije potvrde, receipt sacuvan. Studio i Tunnel Running; 29 redovnih poslova, isto vrijeme i broj dohvata; prvi prirodni ciklus oko 18:31. Stvarni preglednik 390/1366 12 kombinacija razdoblja/distanca, 7/7 28/28 90/90 za sve distance, bez preljeva i JS gresaka. Fizicki telefon nije testiran.

### 2026-12-26 | Recepti | Izbor zvuka i signal isteka
Dorada postojecih RecipeCookingGuide/cookingChime, bez novog timera. Tri kratka alarmna tona, pretpregled ne mijenja rok ni korak, izbor se pamti lokalno s provjerom i sigurnim defaultom. Jednokratni zvuk iz postojeceg prijelaza roka; reset i zatvaranje prekidaju reprodukciju; blokirani audio ne utjece na trajnu vidljivu obavijest. Diskretan puls ruba, bez brzog bljeskanja, staticki prikaz pri prefers-reduced-motion. Svelte 0/0, build, 7/7 ciljanih Chromium scenarija (320 i 1366 px, 5 postojecih i 2 nova); prvi prolaz 6/7 zbog novog testnog selektora bez dijakritike, ispravljen i ponovljen. Fizicki Android zvuk nije provjeren. Redovni MCP vec mirovao zbog postojece uncertain zastite; bez dodatnih dohvata i bez promjene produkcije, rada ili guarda. Kandidat ceka posebno odobrenje Git i staticke objave. Wiki gps-cooking-alarm-20261226.

### 2026-12-26 | Produkcijska potvrda alarma timera
GPS-20261226-cooking-alarm-01 aktivan 07:27:01 CET, commit f326232a740b6feb7ce93ef8962612c9374faf89, obje adrese i 219 resursa po adresi, OpenAPI nepromijenjen, Wiki verified, Git push potvrdjen. Isti PID 32420, prethodni resursi i runtime/companion ocuvani, nejasni guard i 29 redovnih poslova netaknuti. Stvarni preglednik 320/1366 px kroz spremljeni recept, bez upisa ili dodatnog Garmin zahtjeva: izbor, preslusavanje, odabrani signal jednom pri isteku, trajni vizualni signal, reset i korak bez preljeva ili JS greske. Fizicki zvucnik telefona nije testiran.

### 2026-12-26 | Stabilan timer i status MCP osvjezavanja
Stvarne mobilne snimke pokazale pomak pri isteku (ponovno umetanje trajanja, nova obavijest, deblji rub i sirina gumba). U izdvojenom kandidatu stalne dimenzije polja, statusa, rubova, gumba i prikaza vremena; polja onemogucena tijekom aktivnog/privremeno pauziranog timera. Na 320/390/1366 px identicni top/height, scrollTop i scrollHeight prije/poslije isteka. Pasivni status kartice s prstenom, stvarnom zakazanom sljedecom provjerom, pauzom, blokadom, offline i dostupnim stvarnim omjerom aktivnog ciklusa samo ako ga API potvrdi. Bez laznog postotka; postojece izvjesce ne izbacuje aktivni denominator, samo zavrsene cikluse; zatrazeno posebno odobrenje citljivog activeCycle polja, bez promjene ritma, guarda, poziva ili radnika do odobrenja. POST coalescing potvrden u frontend i serveru: zajednicki promise, mutex/pending/running i minimum MANUAL_GAP 60 s; prekid je danas uncertain od 00:04, state blocked/idle; nema novog stvarnog upita. Svelte 0/0, build, 28/28 Chromium, 39/39 Python ukljucujuci 1008 simuliranih ciklusa (max aktivnih 1); inicijalni poziv iz pogresnog unittest import patha ispravljen. Prikaz 25% je provjera sintetickog 5/20, ne dokaz produkcijskog napretka. Kandidat ceka eksplicitno odobrenje za dijagnosticku dopunu i naknadnu objavu. Wiki gps-cooking-alarm-20261226, gps-refresh-indicator-20261226.

### 2026-12-26 | Odobreni stvarni napredak MCP ciklusa
Korisnik posebno odobrio iskljucivo read-only dijagnosticku dopunu. U ServerRefresh dodan procesni activeCycle (eligible=null dok se plan ne potvrdi, processed tek nakon evidentiranog ishoda, ne brojati preskocen posao), nulira se pri zavrsetku i ne persistira. Status izbacuje jos samo postojeci sljedeci termin i cetiri polja zadnjeg ciklusa, bez kopiranja detaljne dijagnostike i bez promjene API sheme. Primjer sintetickoga statusa 328 B nasuprot stvarnoj staroj dijagnostici 49863 B. Indikator koristi postojece manual poll poruke i pauzira zaseban lokalni poll tijekom manual session, zatim nastavlja; ne inicira POST niti Garmin pozive. Aktivno 0-100 samo iz stvarnih processed/eligible; 100 poslova != uspjesan zavrsetak dok radnik ne potvrdi finalizaciju. Blokada i nepotpun ciklus jasno odvojeni. Puna provjera 42/42 Python, 1008 simuliranih ciklusa / 21835 mock poziva, max aktivnih 1 i nepromijenjen ritam; 29/29 Chromium, Svelte 0/0, build. OpenAPI SHA ostao 0b1660cb444ab61b016715c69910d4da716a50926fdb1cd5fe55ef9b513ac371. Trenutna produkcija ostaje GPS-20261226-cooking-alarm-01, MCP 29 poslova blocked/uncertain od 00:04, nema novih stvarnih poziva. Potrebno posebno odobrenje sigurne dijagnostike/oporavka i produkcijske objave, Git commit/push/restarta/povrata; ne zaobilaziti guard. Wiki gps-refresh-indicator-20261226.

### 2026-12-26 | HRV: oporavak i obrada nepotvrdenog datuma
Jednokratni odobreni oporavak: potvrda profila i provjera datiranog dnevnog sazetka, 2741 -> 2743 logicke rezervacije; guard clear, Studio i Tunnel vraceni, privremeni runner uklonjen. HRV 00:04:31, 174 ms i 92 B odgovora; potpuno ista poruka FastMCP reproducirana za nepotvrden datum (izvorni odgovor nije sacuvan). Izolirani kandidat prepoznaje prazan sazetak ili nepotvrden datum samo iz potvrdjenog MCP vlasnika i valjanog odgovora, biljezi deferred bez pisanja mjerenja, sljedeci posao nastavlja; valjan datirani HRV nepromijenjen, 401/403/429 i mreza zadrzavaju zastitu. Nema dodatnog poziva, izmjene ritma ili alternativne sesije. 77/77 backend provjera, 29/29 Chromium, build i Svelte 0/0. Korisnik odobrio objedinjenu objavu HRV, timera i prstena 08:07 CET.

## 26.12.2026. 08:12 CET — produkcijska potvrda
Siguran odobreni oporavak: identitet + jedan datirani sazetak, guard clear 2741 -> 2743, privremeni runner uklonjen. HRV 00:04:31, 174 ms i 92 B odgovora; sinteticki FastMCP reproducirao identicnu duljinu poruke za nepotvrdjen datum, izvorni payload nije sacuvan. Odobreno izricito: nepotvrden datum/prazan sazetak nakon provjere vlasnika odgada samo taj posao bez upisa ili dodatnog poziva, stvarni 401/403/429 i mreza ostaju zasticeni. 77/77 backend, 29/29 Chromium, Svelte 0/0, build. Objavljeno GPS-20261226-refresh-hrv-01 u 08:11:57 CET, Git 2f5ed75f02be4fb7112f8f0119faf830da0fb74c potvrdjen push, 219 resursa po adresi, nepromijenjen OpenAPI, Wiki verified, Studio PID 30016 -> 34724, Tunnel Running. Guard ostaje clear 2743, 29 poslova, prvi termin 08:21:45. Provjera stvarnog HRV i ciklusa zakazana 08:24 i 08:34, bez POST-a ili dodatnih Garmin poziva.

### 2026-12-26 | HRV: dvostruki integritet registracije MCP-a
Naknadna stvarna provjera 08:24: Studio i Tunnel Running, ali 0 ciklusa, guard clear 2743, log Garmin MCP process unavailable. 11:07 arhiva sna 24./25. kompletna, 26. nedostaje, 6/7. Odobrenje popravka 12:30 CET. Izolirani puni SDK startup bez prijave i transporta reproducirao Unexpected Studio MCP contract u training.py jer je drugi, ugnijezdeni SHA ostao stari. Ispravljen samo SHA u training.py i COMPANION_SHA u launcher.py; svi ostali pinovi i HRV funkcija nepromijenjeni. Stari kandidat 1 (ocekivan neuspjeh), novi 0, svih 41 odobrenih MCP alata registrirano, poziv prijave i transport fizicki sprijeceni. Dodan trajni offline verifier scripts/studio_release/verify_companion_registration.py za buduce objave. Nema dodatnog Garmin dohvata; stvarni ciklus prati se nakon objave.

## 26.12.2026. | HRV: puna provjera startup registracije i oporavak
Jutarnji produkcijski test otkrio 0 novih ciklusa, Garmin MCP process unavailable, guard clear 2743, Studio/Tunnel Running. Postojeci launcher provjerio novi HRV SHA, no training.py unutar register_tools imao stari drugi SHA; offline cijeli SDK startup reproducirao Unexpected Studio MCP contract. Kandidat mijenja samo ta dva zavisna otiska (training SHA i launcher COMPANION_SHA); ne mijenja HRV logiku, ritam, kvote, autentifikaciju ili arhivu. Offline test stvarnog SDK-a: stari neuspjeh 1, novi 0, svih 41 dozvoljenih funkcija, prijava i transport blokirani. Novi trajni verifier scripts/studio_release/verify_companion_registration.py. GPS-20261226-hrv-startup-01 objavljen 12:35:10 CET, commit 0467e03842e4f9812d5adf85408a7450f707b470 push potvrdjen, 219 resursa po adresi, OpenAPI identican, Wiki verified, Studio PID 34724 -> 38192; MCP stvarni child stabilan barem 18 s, Tunnel Running. Guard bez promjene 2743. Prvi prirodni ciklus 12:44:40, provjera 12:47/12:55; ne tvrditi stvarni dohvat prije ciklusa. 


### 2026-12-26 | Dob kondicije kao procjena na izvorni datum
Trendovi su trazili samo tocni odabrani datum; Moj profil je imao starije potvrdeno mjerenje. Oba koriste zajednicki lokalni as-of resolver iz user_profile.py: najnoviji potvrdeni dan <= odabrani (365 dana), prednost tocnom detalju samo istog dana, povijest bez izmisljanja komponenti, sirova preciznost ocuvana, vlasnicka potvrda prije i poslije citanja. Helper koristi postojece validirane lokalne zapise, ne mijenja MCP radnik, raspored, guard, povijest ni autentifikaciju. API oznacava stvarni datum; UI zaokruzuje i prikazuje 'Detalji procjene nisu dostupni.' ako ih nema. Odobrena kontrolirana pauza nakon 3. ciklusa, vracanje prethodnog izdanja za sluzbeni gate, objava s rollbackom. 40/40 Python, 6/6 Chromium, Svelte 0/0, build; stvarni headless Chromium 390 i 1366 potvrdio isti prikaz i datum, oba produkcijska API-ja potvrdila identicne raw vrijednosti i zabranu buduceg podatka na starijem datumu. Prvi testni poziv stao na nedostupnom pnpm-u; izravni lokalni alati prosli. Prva dva pokusaja objave stala na krivom parametru locka i nedostajucem direktoriju. Prethodno izdanje ostalo potvrdeno prije uspjeha. Aktivno GPS-20261226-fitness-age-01 od 13:15:04 CET, Git ff2ae07e1c1c78beca7b97666c9f996fee440e4d push potvrdjen, 219 resursa po adresi, OpenAPI nepromijenjen, Wiki verified, Studio/Tunnel Running, 29 poslova, guard clear, iduci ciklus oko 13:24:30.

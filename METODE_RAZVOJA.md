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

### 2027-01-01 | Cilj energije, kalorije uz unos, prognoza oborina i San

- Radar u Pregledu razdvaja snimke RainViewera i iduća dva sata modela Open-Meteo. `weather_radar.py` i GET `/api/weather/radar/forecast` provjeravaju 77 javnih točaka oko Bjelovara, jedinice, lokacije i četvrtine sata u UTC. Predmemorija i pogreške odvojene su po izvoru. Količina u mm odnosi se na 15 minuta prije oznake. Boje su interpolirane, broj za Bjelovar je središnji uzorak. WebKit zadržava položaj tijekom klika.
- Prehrana izvodi energiju iz iste količine koju sprema. Pokriveni su grami, ml, komadi, zaokruživanje, zarez, nula i nedostajući podaci. Bez upisa pri tipkanju.
- San iz Tijeka dana otvara konkretan zapis. Običan ulazak iz drugog alata, kartice ili povijesti preglednika vraća današnji datum u Zagrebu. „Danas” otvara jednu noć. Pasivna obnova i Sleep Coach zadržavaju odabir dok je alat otvoren. Bez izmjena radnika ili GPS-a.
- Prehrana čuva `calorieAdjustment` u postojećem profilu i razdoblju cilja. Zamrzni referencu održavanja bez pomaka. Primijeni pomak jednom prije izračuna grama iz udjela. Odvojeno prikaži razliku prema cilju i održavanju. Provjeri obje granice, nulu, nepoznati unos, ponovni ulazak, dodir, promjenu aktivnosti i datume primjene. U profilu pomični sadržaj ostaje ispod zaglavlja.
- Za GPS-20270101-energy-01 prošle su 1.062 provjere u 18 koraka, 492 kombinacije prikaza i pregled 284 snimke. Provjerena je i javna prognoza za dva sata. Izdanje je objavljeno umjesto zasebnog plana radara. Potvrđena su oba pristupa, 30 registriranih poslova te ponovna provjera prikaza. Preporuka Sleep Coacha može se promijeniti isti dan. U živoj provjeri usporedi trajanje s trenutačnim zapisom te noći.

### 2027-01-01 | OTKOR, Analiza trčanja i ručno tumačenje sna

- Javni naziv je OTKOR. Identitet instalacije, putanje, postojeća ikona i uparivanje ostaju isti. Za `navigation-worker.js`, manifest, pomoćni HTML i privatni `panel.html` provjeriti i prijelaz već instalirane aplikacije u oba smjera, rad bez veze te odbijanje neočekivanog sadržaja pri zamjeni.
- Pregled je bez dodatka za oporavak, kretanje i zone. Provjeriti da otvaranje ciljeva ne traži povijest VO₂ max i da graf ostaje dostupan u Treningu. Sleep Coach prikazuje Zahtjevnost treninga. Zaokružiti tek prikaz oporavka. Pozitivno trajanje kraće od pola sata razlikovati od završetka.
- Usporedbu provjeriti s današnjim datumom na obje strane. `routeWind.ts` prati položaj i smjer kretanja u sve četiri boje rute. Razlikovati meteorološki smjer, procjenu na dionici i prekide GPS-a. U kontekstu saune razdvojiti uredne posjete, povratak i nepotpun zapis. Posjeti nisu osobno mjerenje plazme.
- `sleep_ai.py` i `SleepInterpretation.svelte` traže ručni pregled i potvrdu za istu noć, sadržaj i model. Slati samo predviđena polja, bez bilješki i identifikatora, bez automatskog ponavljanja i trajnog spremanja odgovora. Isprobati promjenu noći, promjenu izvora nakon pregleda, odbijanje i pogrešku vanjske usluge na simuliranim odgovorima.
- GPS-20270101-otkor-01 aktiviran je na obje adrese. Prošlo je svih 1.020 provjera i 492 kombinacije prikaza prije i poslije objave, uz isti sadržaj 235 datoteka u dvije izgradnje. Potvrđena su oba pokretača, 30 redovnih poslova i privatni indeks. Provjera u preglednicima koristi simulirano stanje obnove arhive. Vanjski AI poziv i fizički telefon nisu testirani. Više u zapisu `gps-otkor-20270101`.

### 2027-01-01 | San, Sleep Coach i Pregled

- Prati noć prema danu buđenja. Iz postojećeg MCP odgovora spremi samo provjerene faze, mjerenja i preporuke. Za odabrani datum odvoji zabilježeni san od potrebe iduće noći. Zaštiti vlasnika prije i nakon čitanja, a stari sažetak od proturječnih vremenskih nizova. Prikaz prati reviziju bez dodatnog rada prema Garminu. Provjeriti pokrivenost cijelog razdoblja i prazne datume. Za ponovljivu dopunu zatvoriti posao prije obnove redovnog MCP-a.
- Tjedne usidri u lokalni ponedjeljak i provjeri mjesec, godinu i promjenu sata. Iz Pregleda se otvara pripadajući san u Oporavku. Potrošnja u Aktivnosti i ciljevima koristi isti odgovor kao Prehrana, s potvrđenim prethodnim mirovanjem. Preostala mjerenja su u detaljima, a opterećenje ostaje u Treningu.
- Radarske snimke javnog izvora drži odvojeno od prognoze i rute. Provjeri regiju, izvor, starost, ograničenja predmemorije, prijelaz između okvira te razliku između prekida i prazne snimke. Provjeriti teme na dva zaslona i u tri preglednika. Isti PWA radnik traži dokaz istog sadržaja i provjeru novog HTML-a u postojećoj predmemoriji.
- Prije uklanjanja stare Garmin postavke usporedi izvore i provjeri redovnu obnovu bez nje. Prvi uvoz ostaje plan u `PRVI_UVOZ_MCP.md`. Popis čitanja usporediti s dopuštenim imenima i odvojiti prvu potvrdu korisnika od kasnijih obnova.
- Izdanje GPS-20270101-sleep-overview-01 aktivirano je na obje adrese. Potvrđeno je svih 761 provjera i svih 492 prikaza prije i poslije objave. Zasebno su provjereni stvarni podaci, obje teme i obnova bez starog ključa. Fizički uređaj ostaje neprovjeren. Wiki gps-san-coach-kalendar-20270101.

### 2027-01-01 | Jutarnja provjera i oporavak Studija

- Prije odobrene pauze provjeri miran ciklus. Kad je pokretač instaliran, u privatnom direktoriju studio-recovery pozovi controller.py begin i potvrdi održavanje. Po povratku provjeri Studio, pozovi end i ponovno potvrdi redovni rad. Vidi MAINTENANCE.md. Uparivanje i potvrda pokreću samo zaustavljen Studio. Prekid veze ili 502–504 otvaraju spremljenu stranicu. Sažetak se sprema uz privolu po uređaju i može se obrisati.
- MCP u prvom dopuštenom ciklusu nakon kraja sna provjerava jučerašnji sažetak. Bez sna koristi jutarnji prijenos, a bez obaju signala prijepodnevnu provjeru. get_device_last_used mijenja red čitanja samo uz valjan dokaz. Zaštite, ručna obnova i nove aktivnosti ostaju neovisne. Pregled i Prehrana odvajaju privremenu potrošnju od potvrđene.
- Vite čuva interna imena radi ponovljivosti. Neovisna izgradnja uspoređuje svaku datoteku. Provjeriti obje teme, prekid i povrat veze, ažuriranje nakon buđenja, registraciju i povrat pokretača u izolaciji. GPS-20270101-wake-recovery-01 objavljen je na obje adrese. Prošle su 2143 provjere i 492 kombinacije prikaza prije i poslije objave. Potvrđeno je 30 poslova i privatni pokretač u tri preglednika. Wiki gps-studio-oporavak-20270101.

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

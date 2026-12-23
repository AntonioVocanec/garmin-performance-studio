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

### 2026-12-23 | R3

GPS-20261223-perf-core-03 obuhvatio je učitavanje četiriju područja i PWA. Metode i mjerenja ostaju u METODE_RAZVOJA_R3.md i Wiki gps-metode-razvoja-r3.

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

### 2026-12-23 | Nadzor i tekstovi

Aktivirano GPS-20261223-freshness-01, Git 34099ce5. app.py i studio_diagnostics.py uz minutnu dijagnostiku čitaju status izvora, datume očitanja, nedavne praznine i poznata ograničenja dohvata. Nema dodatnog prometa iz preglednika. Graf opterećenja nakon ciljane povijesne dopune koristi potvrđene vrijednosti za oba dana. frontend/index.html, legacy/dashboard.ts, training/loadFocus.js, analytics/RunJourney.svelte i komponente Pregleda, Prehrane i Laboratorija uklanjaju suvišne napomene, statistiku zahtjeva i trajanja obrade. Provjereno kroz 29 Python i 4 JS testa, Vite, svelte-check te Chromium i WebKit. Tri neuspjela starija scenarija ponovljena su i na prethodnom izdanju. Ručni izvori nemaju dnevni rok, a dio statusa postaje poznat tek nakon korištenja. Detalji u Wiki gps-univerzalni-nadzor.

### 2026-12-23 | Prva Dotova revizija

GPS-20261223-dot-p1-02 i GPS-20261223-dot-final-02. Detalji svih 30 nalaza i provjera u METODE_RAZVOJA_DOT.md i Wiki gps-metode-razvoja-dot.

### 2026-12-23 | R2, sinkronizacija aktivnosti i VO₂

Aktivirano GPS-20261223-r2-01, kod 1de4e61a. Detalji u REVIZIJA_R2.md i privatnom Wiki gps-revizija-r2.

- ActivitySync uzima lokalni dan spremljenog trčanja iz baze. Namjenska provjera dnevnog running VO₂ koristi potvrđeni profil, privatnu arhivu i odvojeni ograničeni red po datumu. Prazan odgovor ne popunjava graf starim mjerenjem. Otvoreni graf provjerava reviziju lokalne arhive svakih 30 s, bez poziva Garminu. Izvori u studio_analytics/activity_sync.py, hill_sync.py, vo2_dated_archive.py, server.py, app.py i frontend/src/vo2/localArchive.ts.
- Arhiva aktivnosti ima do 256 zahtjeva po UTC danu. Razmak između početaka iznosi najmanje 337,5 s. Zadrži potrošnju i sljedeći termin kroz restart. Bez sustizanja propuštenih termina. Odgode izvora imaju prednost. Izvori u activity_sync.py i run_queue.py.
- Zasebno vodi potvrdu Chronica i Ratio u load_ratio_history.py i studio_diagnostics.py. Priznaj valjane watchRpe i watchFeel bez proglašavanja drugih dijelova aktivnosti dovršenima.
- U weekApi.ts nakon potvrđenog upisa drugim karticama pošalji samo nasumičnu oznaku. Obnovi vlastiti tjedan uz očuvanje skice. Povijesti u legacy/dashboard.ts razlikuju ustanove u sažetku. foodSearch.ts prepoznaje postotak u brendu uz točan postotak proizvoda.
- Regresije obuhvaćaju šest obitelji testova OL2-T1/T2 i TL2-T1–T4. Potvrđeno 118 Python provjera, 20 provjera izdavanja, 11 JS testova VO₂, 36 ponovljenih provjera VO₂ u tri preglednika i 48 integracijskih Chromium provjera. Pregled i Laboratorij imaju 85 prolaza i jedan preskok simulacije dodira u WebKitu. Ručni povratak na osvježavanje ostaje kad je lokalna pohrana zabranjena.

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

## R3: porijeklo i sigurnost podataka, 23. prosinca 2026.

- **R3-SYNC.** Za lokalno ograničene radnike testirati *stvarni* put rezervacija, a ne samo konstante: simulirani UTC dan, promjene sata u oba smjera, ponovno pokretanje procesa i prekinute upise. Prije i nakon provjeriti, odvojeno, lokalno brojilo poslova, stvarne transportne zahtjeve i izvore izvan tog brojila. Niti jedan pogrešan ili ekstreman rok ne smije dopustiti raniji pokušaj. Granice izmjerene u simulaciji nisu obećanje davatelja usluge.
- **R3-VO2 i nadzor.** Odvojiti vrijeme zadnjeg pokušaja, zadnjeg uspješnog odgovora i datum stvarnog mjerenja. Prazan odgovor povezan s potvrđenim profilom nije tehnički kvar i nije mjerenje. Pri pogrešci smije ostati jasno datiran stariji uzorak, ali mu se ne dodjeljuju datum ni svojstva novoga. Za namjensku i periodičku provjeru koristiti jednakost stvarnog profila i datuma, deduplikaciju i već postojeće proračune pokušaja. U regresiju staviti stvarnu oznaku proizvođača i varijante iz starije pohrane.
- **R3-TR.** U kalendaru i zbrojevima korisnički prikaz razlikuje potvrđenih 0, nepoznatu udaljenost i nepotpun zbroj. Širenje postojećih lokalnih sportskih prikaza ne proširuje kriterije za dohvat od davatelja. Preklop izvornih stranica ne smije udvostručiti mjerenje. Sirovi komplementarni podaci za drugi modul ne smiju nestati poslije uklanjanja istovjetnih redaka.
- **R3-OV.** Dva prikaza iste datirane mjere provjeriti u oba redoslijeda otvaranja. Prioritet se temelji na dokazu o primarnom uređaju, izvoru i danu; vrijeme završetka HTTP zahtjeva nije datum mjerenja. Kad jedna kartica ne može zapisati obavijest zbog blokirane ili pune pohrane, pravi povratak u drugu karticu revalidira samo vidljivi kontekst kroz lokalni API. Ne slati privatne vrijednosti između kartica i ne pokretati vanjski dohvat u tu svrhu.
- **R3-NUT.** U sintetičkom putu fotografija → prijedlog → izbor iz kataloga uspoređivati iste postotke i matematičko značenje deklaracije. Decimalni zarez i točka smiju biti isto; raspon i znak nejednakosti nisu ista tvrdnja. Nesiguran rezultat ide na potvrdu, ne na automatski odabir.
- **R3-CACHE.** Za kratkotrajnu memorijsku predmemoriju provjeriti korekciju sistemskog sata unatrag i višeminutno mirovanje računala. Rok odabranog dana ograničavaju oba sata: ne smije se produžiti vraćanjem zidnog sata niti preživjeti predugo mirovanje ako monotoni sat u tom okruženju miruje.

Radni dokaz: datirana R3 revizija i očišćeni prilozi. Ovaj odjeljak opisuje razvojni postupak, a ne potvrdu da je izdanje aktivirano; stvarna aktivacija vodi se isključivo u produkcijskom manifestu i privatnom Wikiju.

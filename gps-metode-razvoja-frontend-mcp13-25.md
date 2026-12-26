# Garmin Studio – frontend i lokalni MCP, 24. i 25. prosinca 2026.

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

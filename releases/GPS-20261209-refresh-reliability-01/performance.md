# Garmin Performance Studio · pouzdanost osvježavanja

Aktivno izdanje je `GPS-20261209-refresh-reliability-01`, aplikacijski commit `ccd02891d6b5d78b0a362e4c7447824a5ae84162`, SQLite shema 18. Produkcijski baseline bio je `GPS-20261209-meal-gallery-01` (`db4c254`), koji već uključuje izdanje `GPS-20261209-production-latency-01`. Verifikacija koristi snimku stvarno posluženih datoteka tog novijeg izdanja.

| Zadatak | Status | Rezultat |
|---|---|---|
| 1. Koordinacija | PASS | Istodobni čitatelji dijele zahtjev za isti izvor i raspon. Brzo ponavljanje ručnog osvježavanja i kvote obrađuju se na zajedničkom poslužitelju. |
| 2. Posljednji valjani podaci | PASS | Stvarne nule preživljavaju timeout i 429. Zadržani rezultat nosi prethodni datum dohvata i oznaku zastarjelosti. |
| 3. Zdravstvena arhiva | PASS uz ograničenje | Ponovljeni istovjetni zapisi preskaču upis. Odvojeno je mjereno čekanje na Python lock, otvaranje, SQLite write lock, SQL i commit. Uzrok jednokratnog povijesnog incidenta ostaje nepoznat. |
| 4. Mobilne interakcije | PASS uz mješovite rezultate | P95 početnog TBT-a je manji. Prvi klik i izbornik nemaju dosljedno ubrzanje. |
| 5. Paket i grafikoni | PASS | Manji početni JS i ECharts. Odgođeno učitavanje trendova i naprednog uređivača. Provjereni su otvaranje, ponavljanje i pristupačnost grafikona postojećom regresijom. |
| 6. Dulja sesija | PASS u testiranom opsegu | 200 promjena datuma, 400 prijelaza, dva taba, serije otvaranja dijaloga i grafikona. |
| 7. Android i Tailscale | PARTIAL | Tailscale HTTPS provjeren s računala. Android uređaj na tailnetu bio je offline, bez dostupne ADB veze. |
| 8. Regresija | PASS | 204 backend testa, 232 Chromium i 232 Firefox testa, čist typecheck, produkcijski build, provjera istovjetnosti i integriteta arhive. |
| 9. Aktivacija | PASS | Oba pristupa poslužuju svih 61 datoteku verificiranog builda. Četiri preglednička produkcijska scenarija prolaze. |

## Garmin, kvote i životni vijek podataka

Povijesne serije od 41/80 i 66/80 nisu provedene na istom zamrznutom stanju vanjske kvote. Prethodni kod je na force zaobilazio svježi rezultat, u ključ reda uključivao force i odbacivao HTTP Retry-After. Nakon završetka jednog zahtjeva mogao je odmah krenuti novi. Usporedba dviju stvarnih serija sama po sebi ne utvrđuje koliko je 429 odgovora uzrokovao taj kod.

Koordinacija koristi postojeći cache izvora i ograničeni pool od 12 radnika s najviše 48 aktivnih ili čekajućih poslova. Osnovni izvori odabranog dana imaju prednost pri predaji. Isti ključ uključuje putanju i parametre, uključujući stvarni raspon datuma. Dodatno ograničenje od 12 obuhvaća MCP i Personal API čitanja kroz safe_call iz različitih modula. Native Connect koristi postojeću serijalizaciju sesije. Prvo opravdano force čitanje osvježi izvor, a sljedeći force unutar 30 sekundi koristi rezultat prethodnog force čitanja. Aktivni zahtjev mogu dijeliti različiti tabovi i uređaji na istoj instanci poslužitelja.

Za 429 poštuje se broj sekundi ili HTTP datum u zaglavlju Retry-After. Bez zaglavlja čekanje počinje između 7,5 i 10 sekundi, raste eksponencijalno i ograničeno je na 300 sekundi uz jitter. Nema automatskih ponavljanja 429. Prvi čitatelj nakon isteka provjerava pogođeni izvor. Ograničenje prijave je zajedničko, a za čitanja se konzervativno grupiraju putanje iz iste obitelji servisa. Vanjska raspodjela Garminovih kvota između obitelji nije javno potvrđena. Prepoznatljiv MCP odgovor o ograničenju prekida poziv. Više 401 odgovora za isti odbačeni token može ponovno koristiti token koji je druga dretva već obnovila.

U 20 determinističkih ponavljanja serije od 80 uzastopnih ručnih osvježavanja nakon uspješnog čitanja, trajno simulirani 429 uzrokovao je prije 80, a sada jedan vanjski poziv po seriji. Svih 80 odgovora sada može prikazati prethodnu valjanu vrijednost za isti ključ. Svih 80 nose oznaku ograničenja i zastarjelosti, uključujući 79 odgovora tijekom cooldowna. Broj svježih odgovora u ovom stresnom slučaju je nula. U uspješnoj brzoj seriji slijede jedno osvježavanje i 79 cache hitova. Normalno čitanje iz toplog cachea ne zahtijeva vanjski poziv. Stvarna produkcijska provjera obuhvatila je jedno redovno i jedno prisilno čitanje, oba sa svih šest osnovnih grupa i bez prijavljenog 429. Pri ručnom osvježavanju dva dodatna izvora poslužila su posljednje valjane rezultate.

Danas uobičajeno vrijedi pet minuta, za prethodni dan 15 minuta, za starije datirane raspone šest sati, a za zone pulsa i profil jedan sat. Kada raspon obuhvaća više dana, mjerodavan je njegov zadnji dan. Neuspješan dohvat može zadržati prethodni rezultat za isti ključ najviše 24 sata, uz kapacitet od 512 ključeva u memoriji. Arhivska mjerenja čuvaju se zasebno. Djelomičan rezultat bez cjelovitog prethodnika ostaje označen djelomičnim i tijekom čitanja iz cachea. Raspone arhiviramo po stvarnim datumima i vremenu uspjeha svakog dijela. Dnevnik ostaje dostupan dok Garmin čeka. Ručno osvježavanje zadržava postojeći prikaz i prikazuje stanje osvježavanja. Izvori prikazuju vrijeme dohvata i ograničenje.

## SQLite i zamrznuti odgovor

Primarna usporedba ima 20 parova na izdvojenim bazama, s izmjeničnim redoslijedom starog i novog procesa. Oba obrađuju isti Garminov odgovor. U izdvojenoj provjeri isti su svi normalizirani podaci, 1.013 zdravstvenih mjerenja, 528 zapisa dostupnosti, 798 aktivnosti i 389 zapisa njihove pokrivenosti, uključujući vremenske oznake. Health observations koristi postojeći složeni indeks.

| Metrika u ms · p50 / p95 / max | Prethodno | Aktivno |
|---|---:|---:|
| Backend fiksnog odgovora | 324 / 337 / 469 | 225 / 240 / 347 |
| Spremanje zdravstvenih mjerenja i pokrivenosti | 12,25 / 13,93 / 42,88 | 4,50 / 5,11 / 10,58 |
| SQLite konekcije po odgovoru | 8 | 5 |

Zdravstvena mjerenja i pokrivenost spremaju se u jednoj sinkronoj transakciji. Jednake vrijednosti s novijim izvornim timestampom i dalje ažuriraju timestamp. Čitanje istih redaka s istim stanjem i timestampom daje nula promijenjenih redaka. Profiliranje je pokazalo približno 904 tisuće poziva za normalizaciju ključeva po fiksnom odgovoru. Ograničeni cache od 256 rasporeda polja ubrzava ponovno prepoznavanje istih Garminovih struktura i čuva izvorni redoslijed odabira.

Na kopiji baze s namjerno zadržanim write lockom izmjereno je 423 ms čekanja, 0,2 ms SQL-a i oko 4 ms za commit i zatvaranje. To potvrđuje da se ta kašnjenja sada mogu razlikovati. Izvorni događaj od 5,28 s nema zapis s tim razlaganjem. WAL, busy timeout, checkpoint i politika trajnosti zadržavaju prethodne vrijednosti. Nema novog pozadinskog reda za upise.

## Mobilna mjerenja i paketi

Svaki scenarij navigacije ponovljen je 20 puta za svaki build na desktopu, pri mobilnoj širini s četverostrukim CPU usporenjem i uz simuliranu sporu mrežu. UI koristi kontrolirane odgovore. TBT zbraja trajanje iznad 50 ms po dugom zadatku unutar mjerene interakcije. Brojevi ispod prikazuju p50 / p95 / maksimum u ms.

| Scenarij | Prethodno | Aktivno |
|---|---:|---:|
| Dnevnik spreman, mobilna emulacija | 878 / 976 / 1088 | 875 / 967 / 1094 |
| Početni TBT | 170 / 235 / 241 | 169 / 212 / 244 |
| Prvi klik do otvorenog „Dodaj unos” | 223 / 260 / 273 | 225 / 263 / 267 |
| Prehrana → Pregled | 378 / 396 / 508 | 371 / 386 / 413 |
| Hladna promjena datuma, spora mreža | 230 / 232 / 232 | 231 / 232 / 232 |
| Pretraživanje nakon otvaranja | 16 / 21 / 22 | 16 / 20 / 22 |
| Otvaranje izbornika obroka | 250 / 267 / 267 | 245 / 274 / 277 |
| Otvaranje izvješća do vidljivog canvasa | 33 / 47 / 372 | 33 / 46 / 365 |

Povratak u Pregled s valjanim cacheom u svim uzorcima koristi nula API poziva. Tri CPU traga po buildu izdvajaju petlju iscrtavanja EChartsa, Svelte mikrozadatke i layout pri navigaciji. Najveći pojedinačni troškovi iscrtavanja/layouta ostaju vidljivi. Sažeci scripting/style/layout/paint/GC i najdulji zadatak po interakciji nalaze se u benchmark.json. Scenariji u dugoj sesiji uključuju Playwrightovo čekanje da se kontrola može koristiti.

Dnevnik pri hladnom ulasku preuzima 136.342 → 114.968 bajtova JS sadržaja. Napredni uređivač kataloga i komponenta Trendovi učitavaju se pri otvaranju. Osnovna forma „Dodaj unos” dostupna je odmah. Zajednički format za datum i brojeve ponovno se koristi. U svim scenarijima zadržane su interakcije grafova i čitači prikazanih podataka.

ECharts raw iznosi 617.451 → 611.504 B, gzip razine 9 iznosi 205.737 → 203.919 B, a stvarno HTTP tijelo s produkcijskim gzipom 216.381 → 214.448 B. Produkcijski gzip za NutritionShell iznosi 98.610 → 76.300 B. Lockfile sadrži jednu verziju EChartsa i zrenderera (6.1.0). Koriste se Canvas i potrebni tipovi grafikona, uz običnu legendu. Vite i dalje javlja prelazak praga od 500 kB. U prvoj eksperimentalnoj varijanti samo odvajanje Trendova nije pouzdano poboljšalo prvi klik, a početni maksimalni TBT dosegao je 325 ms. Objavljena varijanta uključuje dodatno odvajanje uređivača i ponovno korištenje formatera.

## Stabilnost, fizički uređaj i povrat

U najduljem testu jedan je preglednik prošao 200 promjena datuma, 400 prijelaza između modula, 40 otvaranja izbornika i dijaloga te je držao drugi tab otvorenim. Nakon GC-a heap iznosi 11,18 MB na 20., 13,50 MB na 100. i 13,96 MB na 200. ciklusu. Na posljednjoj kontrolnoj točki izmjereno je 265 listenera, pet instanci grafikona, jedan timeout, nula intervala i nula aktivnih zahtjeva. Broj DOM čvorova koje CDP prati raste s 4.557 na 4.593. Ovaj test ograničava zaključak na promatranu sesiju. Testirano je i 20 zatvaranja i otvaranja grafičkog izvješća, offline/online, simulirani pagehide/pageshow te postojeći scenariji isteka cachea i zagrebačke ponoći. U odvojenom backend testu 1.200 lokalno simuliranih čitanja završilo je s nula otvorenih poslova i točno 512 zapisa u cacheu.

**Protokol za fizički Android** (otprilike pet minuta po mreži):

1. Na kućnom Wi-Fiju zatvori pa pokreni instaliranu aplikaciju. Zabilježi vrijeme do dostupnog dnevnika i vrijeme do otvorenog „Dodaj unos”. Ponovi s već otvorenom aplikacijom.
2. Prijeđi Prehrana → Pregled → Prehrana, izmijeni dva datuma i vrati se na početni. Usporedi datum, zbrojeve i vrijeme zadnjeg dohvata. Jednom dodirni osvježavanje.
3. Otvori kameru iz izbornika obroka, vrati se iz kamere pa prebaci aplikaciju u pozadinu i ponovo je otvori. Provjeri da odabrani datum i stanje unosa odgovaraju prethodnom stanju.
4. Uz uključen Tailscale ponovi na mobilnim podacima, privremeno prekini mrežu i ponovno uspostavi vezu. Provjeri vidljive spremljene podatke, mogućnost ponovnog pokušaja i otvaranje dnevnika. Zabilježi uređaj, verziju preglednika/PWA, mrežu, vrijeme i korak na kojem je uočen problem.

Izdanje ima sigurnosnu kopiju SQLitea, prethodnih izvora i prethodnog dist direktorija u lokalnom backups direktoriju pod ID-om izdanja. Za povrat treba zaustaviti verificirani proces, vratiti backend iz previous-source i index.html iz previous-live-dist, ponovno pokrenuti registrirani Windows zadatak i provjeriti oba pristupa prema manifestu prethodnog izdanja. Starije datoteke s hashom ostavljene su dostupne zbog otvorenih tabova. Shema ostaje 18 i kodni rollback koristi postojeću živu bazu.

Nakon aktivacije svi moduli otvoreni su u Chromiumu i Firefoxu na širinama 390 i 1440 px preko lokalnog i Tailscale pristupa. Provjerena su sva 61 SHA-256 hasha na oba pristupa, stanje svih 30 nutritivnih tablica, SQLite integrity_check i foreign_key_check. Detalji četiriju smoke prolaza i verzija izvora nalaze se u local-activation.json i release-manifest.json. Testni upisi izvedeni su na izdvojenim bazama.

# GPS — Frontend Performance & Architecture 1.0

25. prosinca 2026. · Kandidat `GPS-20261225-frontend-01` · Polazište `GPS-20261225-ui-unified-01`

**Status je kandidat za pregled. Aktivacija nije provedena.** Za konačnu odluku važne su razlike prema kontroli, ograničenja mjerenja i preostali neuspješni testovi. Oznaka 1.0 odnosi se na ovu nadogradnju. Nema promjene broja aplikacije ni API-ja.

## Sažetak

Najveći pomak je na grafikonima i početnoj veličini koda. Početni JS manji je za 7,5 % u Pregledu, 40,4 % u Treningu, 2,6 % u Prehrani i 35,9 % u Laboratoriju. Promjene razdoblja na sporijem mobilnom profilu ubrzane su za 28 % na Running Tolerance. Za 365 dana prikaz vaganja skraćen je sa 165 na 85 ms, a HRV-a s 216 na 83 ms. Izračuni ostaju na izvornim podacima.

**Cilj 25 % bržeg otvaranja sporijih alata nije potvrđen.** Na mobilnom profilu prvi ulazak u velike popise skraćen je za 2,1 do 7,7 %. Dodavanje unosa, izbornici, pretraga dodataka i aktivnosti te provjereni grafikoni bili su ispod 200 ms. Promjena datuma od 224 ms, pretraga 750 namirnica od 248 ms i povratak punog popisa nakon brisanja upita od 1.570 ms ostaju iznad cilja.

U prvoj seriji na desktopu najveće je usporenje zabilježeno pri otvaranju Prehrane (220 → 254 ms). Naizmjeničnim pokretanjem starog i novog paketa još deset puta po profilu, medijan prvog ulaska u Prehranu bio je 216 → 233 ms na desktopu i 1.092 → 1.119 ms na mobilnom profilu. Smjer usporenja se ponovio. Ukupni nalazi ne opravdavaju tvrdnju da se svaka kartica otvara brže.

**Preporuka je zadržati aktivno izdanje do odluke o preostalim padovima.** Svih pet novih razlika u glavnom skupu prošlo je pri zasebnim provjerama. Na obje verzije ostao je 361 zajednički pad u pregledniku i šest ponovljivih nalaza u Pythonu. Dugotrajna stabilnost memorije ostaje otvorena.

## Polazište i način mjerenja

- Prije zahvata provjereni su posluženi HTML, privatni manifest, lokalni statički sadržaj i zapis aktivnog izdanja u Wikiju. SHA-256 posluženog HTML-a bio je `c8c15b4720ff5e73c9f6aa27e94f693d666cf6b0f24c02bd76c509d0ea90dd25`. Grana `gps/frontend-performance-20261225` krenula je od `b334567d`.
- Prva mjerenja napravljena su prije izmjene koda na zasebnom buildu tog commita. Budući da ponovno generirani resursi imaju različite otiske, u glavnim tablicama su usporedna mjerenja točnih označenih paketa. Stari je ponovno poslužen iz izolirane kopije. Preko lokalnog HTTP-a provjeren je svaki bajt svih 194 starih i 212 novih datoteka. Testirani build kandidata sačuvan je za paket. Ponovna izrada iz istih ulaza dala je različita imena ili otiske za 62 od 212 datoteka. Usporedba 516 ulaznih datoteka nije našla razliku izvora.
- Chromium bez prozora, desktop 1.440 × 900, mobilna emulacija Pixel 7 s četverostrukim usporenjem CPU-a. To nije mjerenje na fizičkom Androidu. Lokalni FastAPI koristi prazne izdvojene SQLite datoteke. Vanjski i zdravstveni odgovori su simulirani. Servisni radnik isključen je tijekom mjerenja HTTP predmemorije, zasebno je provjeren u PWA scenarijima.
- Medijani triju pokretanja po ulazu, uređaju i stanju predmemorije. Mjeri se od navigacije do prvog sljedećeg iscrtavanja nakon nestanka početne poruke i potvrde spremnosti sadržaja. Datum je mijenjan devet puta po profilu, a otvaranje dijaloga tri puta od pritiska do polja pretrage. U testovima popisa i grafikona desktop je širok 1.366 px. Mjerenje u više kadrova uključuje čekanje na osvježavanje zaslona.
- Rezultati pri praznoj predmemoriji ovise o lokalnom prijenosu, rasporedu rada procesora i simuliranim odgovorima. Mali uzorci pokazuju smjer i raspon za ovu konfiguraciju, bez jamstva za druge uređaje. Dodatni test sa sporom mrežom koristi 80 ms latencije i 750 kB/s. Nije uključen u glavne medijane.

Izvorno mjerenje prije izmjena dalo je sljedeće medijane u ms. U parovima su prvi ulazak i ponovno učitavanje.

| Profil | Pregled | Training & Load | Prehrana | Laboratorij |
|---|---:|---:|---:|---:|
| Desktop | 366 / 138 | 304 / 116 | 253 / 90 | 199 / 74 |
| Android ×4 | 1.508 / 598 | 1.507 / 515 | 1.128 / 416 | 978 / 346 |

Taj je build pri izravnom ulasku u Pregled, Trening ili Laboratorij učitao 775.886 B JS-a i 301.617 B CSS-a. Prehrana je učitala 618.892 B JS-a i 267.078 B CSS-a. Broj zahtjeva po karticama istim redoslijedom bio je 5, 5, 3 i 2.

## Učitavanje aplikacije i kartica

Vremena su u milisekundama. Prvi ulazak pokreće cijelu aplikaciju na navedenoj kartici. Topli ulazak ponovno otvara istu adresu u istom kontekstu. Predznak minus označava kraće čekanje.

| Uređaj i kartica | Prazna prije | Prazna poslije | Promjena | Topla prije | Topla poslije | Promjena |
|---|---:|---:|---:|---:|---:|---:|
| Desktop · Pregled | 316 | 317 | +0,3 % | 113 | 116 | +3,2 % |
| Desktop · Training & Load | 281 | 289 | +2,9 % | 112 | 95 | −14,8 % |
| Desktop · Prehrana | 220 | 254 | +15,5 % | 95 | 96 | +1,3 % |
| Desktop · Laboratorij | 197 | 198 | +0,8 % | 76 | 71 | −6,7 % |
| Android ×4 · Pregled | 1.514 | 1.522 | +0,5 % | 609 | 643 | +5,5 % |
| Android ×4 · Training & Load | 1.516 | 1.501 | −1,0 % | 493 | 500 | +1,3 % |
| Android ×4 · Prehrana | 1.087 | 1.115 | +2,6 % | 412 | 430 | +4,2 % |
| Android ×4 · Laboratorij | 964 | 949 | −1,6 % | 334 | 332 | −0,4 % |

Početno preuzimanje na desktopu, prikazano kao prije → poslije. JS i CSS su raspakirane tisuće bajtova. Mrežni JS uključuje zaglavlja koja preglednik uračunava u transferSize. Zahtjevi obuhvaćaju lokalni API do 300 ms nakon spremnosti.

| Izravni ulazak | JS, kB | CSS, kB | Mrežni JS, kB | API, prazna | API, topla |
|---|---:|---:|---:|---:|---:|
| Pregled | 775,9 → 717,5 | 301,6 → 282,2 | 288,6 → 274,6 | 5 → 5 | 5 → 5 |
| Training & Load | 775,9 → 462,5 | 301,6 → 202,6 | 288,6 → 177,4 | 5 → 4 | 5 → 4 |
| Prehrana | 618,9 → 602,9 | 267,1 → 259,3 | 228,8 → 227,7 | 3 → 3 | 3 → 3 |
| Laboratorij | 775,9 → 497,2 | 301,6 → 202,6 | 288,6 → 190,0 | 2 → 2 | 2 → 2 |

U oba paketa ostaju svi moduli. Cijeli označeni statički sadržaj iznosi 5.700.927 → 5.710.985 B, uključujući ikone i datoteke za izvanmrežni rad. Broj datoteka raste sa 194 na 212 zbog odgođenog učitavanja. Veličina cijelog paketa razlikuje se od količine potrebne za prvi prikaz.

## Odaziv i veliki popisi

| Radnja | Desktop, ms | Android ×4, ms |
|---|---:|---:|
| Promjena datuma Pregleda | 51 → 42 | 230 → 224 |
| Dodaj unos do prikaza pretrage | 31 → 31 | 144 → 145 |

Najveći zabilježeni CLS u svim probama učitavanja bio je 0,0163 → 0,0152. Mjera ne obuhvaća svako programsko pomicanje stranice.

Veliki popisi koriste pet zasebnih ponavljanja po profilu. Pretraga uključuje zamjenu rezultata i dvije slike preglednika. Otvaranje počinje navigacijom, a brisanje upita ponovno prikazuje puni popis. Za 1.000 simuliranih aktivnosti postojeći API prikazuje 50 redaka po stranici. Poslužiteljsko vrijeme na stvarnoj arhivi nije izmjereno.

| Popis | Otvaranje, ms | Promjena | Pretraga, ms | Brisanje, ms | Izbornik, ms | Slušatelji |
|---|---:|---:|---:|---:|---:|---:|
| Desktop · 750 namirnica | 545 → 541 | −0,7 % | 54 → 48 | 211 → 211 | 47 → 50 | 1.724 → 234 |
| Desktop · 400 dodataka | 384 → 397 | +3,4 % | 46 → 46 | 141 → 130 | 49 → 49 | 1.020 → 230 |
| Desktop · 1.000 aktivnosti | 328 → 332 | +1,2 % | 46 → 46 | 50 → 49 | — | 344 → 310 |
| Android ×4 · 750 namirnica | 2.843 → 2.716 | −4,5 % | 284 → 248 | 1.636 → 1.570 | 58 → 58 | 1.724 → 234 |
| Android ×4 · 400 dodataka | 1.924 → 1.883 | −2,1 % | 109 → 104 | 922 → 876 | 49 → 48 | 1.020 → 230 |
| Android ×4 · 1.000 aktivnosti | 1.562 → 1.441 | −7,7 % | 60 → 58 | 98 → 64 | — | 344 → 310 |

## Grafikoni

Promjene razdoblja na već otvorenom grafu završavaju na drugoj animacijskoj slici. U prvoj tablici medijan obuhvaća 32 promjene nakon zagrijavanja. Brojevi zamjena odnose se na svih 36 promjena. Na kraju se provjerava ostaje li platno u zatvorenom alatu.

| Alat | Prije, ms | Poslije, ms | Promjena | Zamjene platna | Platno nakon zatvaranja |
|---|---:|---:|---:|---:|---:|
| Desktop · Endurance Score | 32 | 32 | +0,0 % | 36 → 0 | 1 → 0 |
| Desktop · Running Tolerance | 32 | 32 | +0,0 % | 36 → 0 | 1 → 0 |
| Android ×4 · Endurance Score | 64 | 49 | −23,4 % | 36 → 0 | 1 → 0 |
| Android ×4 · Running Tolerance | 71 | 51 | −28,2 % | 36 → 0 | 1 → 0 |

Prikaz serije od 365 dana s poznatom prazninom, odvojeno po rasponu u ms. Zadnja ćelija uključuje prvo stvaranje od ukupno 24 prikaza. Prvi prolaz nije u medijanima.

| Serija | 7 dana | 28 dana | 90 dana | 365 dana | Stvorene instance |
|---|---:|---:|---:|---:|---:|
| Desktop · masa, kg | 34 → 33 | 33 → 33 | 33 → 34 | 33 → 34 | 24 → 1 |
| Android ×4 · masa, kg | 34 → 32 | 50 → 34 | 83 → 51 | 165 → 85 | 24 → 1 |
| Desktop · HRV, ms | 34 → 33 | 34 → 34 | 33 → 33 | 33 → 33 | 24 → 1 |
| Android ×4 · HRV, ms | 49 → 34 | 65 → 34 | 99 → 50 | 216 → 83 | 24 → 1 |

ECharts se učitava preko echarts/core. Registar sadrži potrebne serije, komponente i CanvasRenderer. Paket EChartsa ostaje 616,7 kB. Upozorenje o veličini ostaje i za RunAnalysis od oko 582 kB. Provjere obuhvaćaju 365 redaka, nulu, nedostajuća mjerenja, promjenu širine, tipkovnicu, zadnje stvarno vaganje, CSV i povratak na odabrano razdoblje.

## Memorija

Nakon prisilnog čišćenja memorije u Chromiumu, u MB. Prvi niz otvara četiri glavne kartice kroz 40 ponavljanja poslije zagrijavanja. Drugi niz mijenja datume, pretražuje, otvara dijaloge i vraća se u dnevnik s drugom otvorenom karticom.

| Proba | Prije, MB | Poslije, MB | DOM na kraju | Slušatelji na kraju |
|---|---:|---:|---:|---:|
| Desktop · 10. i 40. ciklus | 6,49 → 6,63 | 6,43 → 6,58 | 8.247 → 8.166 | 438 → 455 |
| Android ×4 · 10. i 40. ciklus | 6,52 → 6,67 | 6,46 → 6,62 | 8.254 → 8.173 | 438 → 455 |
| Dvije kartice · 40. ciklus | 10,63 | 10,54 | 8.822 → 8.746 | 463 → 480 |
| Dvije kartice · 100. ciklus | 11,29 | 11,20 | 8.834 → 8.758 | 463 → 480 |
| Dvije kartice · 300. ciklus | 12,40 | 12,34 | 8.874 → 8.798 | 463 → 480 |

U duljoj provjeri broj elemenata spojenih na dokument za usporedive cikluse 40, 100 i 300 ostao je 3.193 → 3.137. Nema zaostalih zahtjeva ni otvorenih grafikona u tim uzorcima. Broj DOM čvorova koji broji preglednik porastao je za 52 na obje verzije. Pri ponavljanju samo otvaranja dijaloga, unosa i zatvaranja, od 10. do 60. probe Playwright je na obje verzije dodao 50 čvorova. Ista radnja izravno u stranici ostala je na 3.606 odnosno 3.631 čvoru. To ograničava zaključak o uzroku. Odsutnost progresivnog rasta kroz duži stvarni rad nije potvrđena.

## Promjene u kodu

| Područje | Promjena i provjera |
|---|---|
| Navigacija i Svelte | Za četiri kartice služi jedna komponenta DashboardTabs s aktivnim stanjem i upravljanjem fokusom. Zadržane su adrese, tipkovnica i postojeći izgled. PanelNotice nudi ponovni pokušaj učitavanja. Učitavanje napuštenog Pregleda s pogreškom više ne zadržava Trening. |
| Pregled i Trening | Pregled učitava svoj modul pri prvom otvaranju. Velike serije koriste zamjenu cijelih podataka bez dubokog praćenja svake točke. Nepromijenjeni kalendar se ne gradi ponovno. Kod kasnijeg dolaska današnjeg statusa čuva se samo dan koji je korisnik odabrao. |
| Laboratorij | Arhivski prikaz učitava se odvojeno. Odabrane datoteke ostaju u memoriji, uključujući PDF odabran tijekom učitavanja. Za analizu je i dalje potrebna privola. Revizija arhive provjerava se i između početnog čitanja i registracije slušatelja druge kartice. |
| Prehrana | Katalog namirnica i dodataka dijeli Svelte pretragu, izbornik, potvrdu i dugi pritisak. Slušatelji prekida pritiska postoje samo tijekom geste. Dodatni prikazi mikroelemenata i potrošnje otvaraju se na zahtjev. Izračun kvalitete kataloga čeka otvaranje te sekcije. |
| Zajednički dijelovi | Postojeći mehanizmi datuma, navigacije, poruka i dijaloga prošireni su bez zamjene cijele aplikacije. Svelte koristi `$state`, `$derived` i `$state.raw` za odgovarajuća stanja. Formatiranje brojeva dijeli isti Intl.NumberFormat uz istu preciznost. Nema nove biblioteke, sheme ili trajne pohrane zdravstvenih podataka. |
| Ograničenja migracije | Zadržani su dijelovi imperativnog prikaza, posebno složenije uređivanje arhive i specifične forme. Eksperiment s automatskim skrivanjem nevidljivih redaka uklonjen je jer posljednji red nije uvijek bio dostupan. Usporedba aktivnosti zadržava stranicu od 50 redaka i poslužiteljski upit. Nema novog radnika za fotografije. Test prijenosa i otvaranja galerije ne mjeri trošak stvarne kamere i ne opravdava samostalno takvu promjenu. |

## Lokalni zahtjevi i svježina

| Kontrolirani slijed | Prije | Poslije |
|---|---:|---:|
| Šest istodobnih čitatelja za svaku od četiri podržane GET rute | 24 | 4 |
| Prvo otvaranje sažetka Treninga, lokalni zahtjevi | 5 | 4 |
| Promjene DOM-a pri istim podacima kalendara | 378 | 165 |
| Zakašnjeli završetak osvježavanja nakon prelaska u zalihe, čitanja zaliha | 2 | 0 |

Učitani podaci ostaju u postojećoj ograničenoj memorijskoj predmemoriji s istekom i provjerom revizije. Čitatelj može otkazati svoje čitanje, a zajednički zahtjev prekida se nakon odustajanja posljednjeg čitatelja. Neuspješno osvježavanje postojećeg prikaza označava posljednje dostupne podatke. Ručni zahtjevi dijele isti postupak i ne pretvaraju odbijenu obnovu u novi završeni ciklus. Za drugu karticu prenosi se signal o promjeni bez sadržaja nalaza.

Pri završetku ručno pokrenutog ciklusa dnevni izvori ponovno se provjeravaju za odgovarajući datum. To pri povratku u dnevnik može dodati dva potrebna lokalna čitanja. Automatski ciklus zadržava postojeće lokalne provjere izvora i njihovih oznaka. Status MCP-a sadrži brojilo bez popisa promijenjenih resursa. Potpuna selektivna obnova po svakoj pojedinačnoj promjeni ne može se potvrditi iz tog statusa.

## Regresijske provjere

| Provjera | Rezultat |
|---|---|
| TypeScript i Svelte | `pnpm check` bez pogrešaka i upozorenja. Vite build prolazi uz upozorenje o velikim paketima. |
| Node | 204/204 nakon pripreme lokalnih oglednih prikaza bez osobnih podataka. |
| Postupak izdavanja | 20/20 na testnim podacima, bez produkcijskog prebacivanja. |
| Python | 2.029 izvršenih, 2.014 uspješnih, 11 neuspješnih tvrdnji i 4 pogreške. Pri ponavljanju tih 15 na obje verzije devet prolazi, a istih šest ostaje neuspješno. |
| Playwright kontrola | 2.225 scenarija u Chromiumu s pet radnika. Prvo pokretanje 1.844 uspješna, 367 padova i 14 uvjetno preskočenih. Tih 14 zasebno je prošlo uz namjenski port, izdvojenu bazu i uključene snimke. |
| Playwright kandidat | 2.241 scenarij, 1.875 uspješnih, 366 padova i nijedan preskočen. Isto je pet radnika. |
| Usporedba zajedničkih scenarija | Nakon dopune kontrole prolazi 1.853 na obje verzije, 361 pada na obje, šest prolazi samo na kandidatu, a pet samo na kontroli. Svih 16 dodatnih prolazi na kandidatu. |
| Dodatne provjere | 48/48 novih provjera kroz Chromium, Firefox i WebKit. 33/33 provjere raspona nativnih grafikona kroz iste preglednike, uz preklapanje s prethodnom skupinom. 26/26 provjera čitanja do kraja stranice na oba označena paketa nakon potvrde spremnosti. |
| Testovi performansi | Svih 19 definiranih scenarija iz dodatne konfiguracije i četiri usporedbe iz `playwright.compare.config.ts` prošli su kroz odvojena pokretanja, nakon usklađivanja zastarjelih testova. Uključuju 160 kombinacija kašnjenja i grešaka, 20 otvaranja i zatvaranja grafikona, povratak nakon gubitka veze, otvaranje galerije na dvije širine i duge cikluse. |

### Što je ostalo neriješeno

Pet razlika na štetu kandidata provjereno je zasebno. Kalendar dnevnika, spremanje profila s knjiženjem zalihe i zaštita novije izmjene profila prošli su na svježoj bazi. U kalendaru je zajednički prolaz našao 67 umjesto 47. Dvije provjere pomicanja snimile su prazan datum tijekom početnog učitavanja. Isto je reproducirano na stvarnim označenim ulazima obje verzije odgađanjem glavnog modula. Testovi sada prvo čekaju nestanak početne poruke i valjani datum, pa traže očuvanje tog datuma. Prvotni padovi ostaju u ukupnim brojevima. Šest razlika u korist kandidata također ne dokazuje šest popravaka.

Najviše padova kandidata je u skupinama laboratorij (89), dashboard (41), VO₂ (38), overview (31) i nutrition (26), prema prefiksu naziva datoteke. Dio scenarija traži 15 alata dok kontrolna navigacija nudi 19. Drugi traže stari naziv USDA polja, stari raspored dodataka ili staru tekstualnu potvrdu spremanja nalaza. Dio testova računa na praznu zajedničku bazu. U izdvojenom serijskom pokretanju 207 laboratorijskih i povezanih provjera na međukandidatu 89 ih je i dalje palo. Paralelno izvođenje ne objašnjava sve pogreške. Pojedinačni uzrok svih 361 zajedničkih padova nije potvrđen.

Šest ponovljivih Python nalaza čine tri testa Hill sinkronizacije, broj pozadinskih poslova, broj opažanja nativnih performansi i odgovor na uklonjenu namirnicu u staroj verziji recepta (409 umjesto očekivanog 404). Poslužiteljski kôd ostao je jednak. Bez posebne odluke nisu mijenjani njegovi ugovori.

U testovima su adresa izoliranog poslužitelja i učitani CSS vezani uz stvarnu konfiguraciju i oznake builda. Stariji dodatni testovi performansi još su tražili uklonjene elemente i zaključivali da su aktivnosti spremne čim je dnevnik upotrebljiv. Sad mjere te trenutke zasebno i provjeravaju točan datum aktivnosti nakon kašnjenja do 10 sekundi, odnosno jasnu nedostupnost nakon greške ili isteka. Testovi vremenskih serija koriste zajednički sintetički izvor.

Izvorni ishodi glavnih pokretanja nalaze se u `mjerenja/regression.csv` u paketu. Oznaka `expected` znači očekivani ishod, `unexpected` odstupanje, a `skipped` uvjetno preskočen scenarij. Dodatne i ponovljene provjere preklapaju se s glavnim skupom. Brojevi se ne zbrajaju.

Pokrenute su provjere Pregleda, povijesti, trendova i Tijeka dana, Treninga i aktivnosti, usporedbi, Prehrane, zaliha, recepata, dodataka, lokalnih kataloga, kamere, barkoda i AI tokova te Laboratorija, arhive i privola. Provjeravani su prijelazi preko zagrebačke ponoći uz otvorenu skicu, spori odgovori, brzi klikovi, istodobno uređivanje, gubitak veze, servisni radnik i oporavak. Korišteni su simulirani odgovori i sintetičke datoteke. Nisu korišteni stvarni Garmin, vanjski AI, fizička kamera, čitač barkoda ni stvarne osobne baze.

Usporedba označenih paketa na 320, 390 i 1.366 px obuhvatila je Pregled, Trening, Moj dan, Laboratorij, oba kataloga i usporedbu trčanja. Pri jednakom položaju pomaka tekstovi, veličine i položaji kontrola bili su jednaki u svakom od 21 para. Na 20 parova svi pikseli izvan oznake izdanja bili su jednaki. Na jednome su se 52 piksela zaglavlja razlikovala do jedne razine po kanalu. U ranijoj provjeri bez poravnanja položaj početnog pomaka Prehrane povremeno se razlikovao. To se nije ponovilo u završnom uparenom skupu. Ove snimke ne dokazuju podudarnost svake moguće kombinacije podataka.

## Paket i uvjeti objave

Statički paket `GPS-20261225-frontend-01` sadrži označeni ulaz, statičke datoteke, recept, predložak plana, otiske, izvještaj i razliku izvornih datoteka prema kontroli. Oznaka ulaza ima SHA-256 `517a2eb0d5ccc361fbf3f9551bf292ec7391d5df12961e4407d2b2e691f504c3`. Provjereni su nepromijenjenost 194 prethodna resursa i 12 naslijeđenih poslužiteljskih datoteka te odsutnost sukoba naziva za 72 nova resursa.

Predložak namjerno nema odobrenje ni podatke o budućem procesu. Za eventualnu objavu po pravilu projekta treba ponovno provjeriti vlasnika procesa, zaštite, dnevnik, prethodnu oznaku i početno stanje radnika, zaključati plan i potvrditi njegov otisak. Recept dopušta provjeru samo u prvih 480 sekundi nakon pokretanja Studija, prije prvog ciklusa. Jedini ulaz za objavu ili odobreni povrat ostaje `scripts/studio_release/production_publish.py`. Proba zamjene na aktivnom poslužitelju nije provedena.

Nakon dovršetka izoliranih provjera vraćeno je isto izdanje GPS-20261225-ui-unified-01 preko postojećeg zadatka Studija. Prije pauze redovni je radnik bio uključen, s 21 registriranim poslom i bez aktivnog ili zakazanog zahtjeva u redu nakon završenog ciklusa. Otisci zaštite i dnevnika ostali su isti tijekom pauze. Nakon povratka posluženi HTML, oznaka i OpenAPI odgovaraju prethodnom manifestu. Početno stanje radnika bilo je idle, s 21 poslom, bez pauze, bez zahtjeva na čekanju i sa slobodnom zaštitom. Nije primijenjen ručni POST za pokretanje novog ciklusa. U 08:31 po zagrebačkom vremenu uočen je prvi automatski ciklus, a u 08:35:53 potvrđen završetak. Brojilo je poraslo s 0 na 1, stanje je bilo received, red prazan, zaštita clear, pauza isključena i zadatak Studija u radu. To potvrđuje rad ciklusa. Ne dokazuje da je svaki izvor imao novu vrijednost.

## Zašto 2.225 Playwright provjera i što znači ograničenje Garmina

**Broj 2.225 označava pojedinačne testne scenarije koje je Playwright pronašao na kontrolnoj verziji.** Jedna provjera opisana u kodu može se izvoditi za više širina zaslona, razdoblja, stanja mreže ili različitih redoslijeda odgovora. Broj ne predstavlja 2.225 različitih funkcija, uspješnih provjera ili poziva Garminu. Kandidat ima još 16 scenarija. Rezultati prvih pokretanja i ciljane ponovne provjere navedeni su odvojeno.

**Otvaranje kartice i poziv Garminu dvije su odvojene radnje.** Preglednik šalje lokalni GET. Na primjer, u `app.py` ruta `/api/dashboard` poziva `server.py` i funkciju `build_dashboard`. Među izvorima su čitanja koja pri nedostatku lokalnog rezultata mogu koristiti Garmin. Ruta `/api/garmin-profile` poziva `safe_garmin_connect_profile_call`, koja također može potražiti podatak izvan predmemorije. Parametar `force=false` isključuje prisilno osvježavanje, ali ne jamči odgovor isključivo iz lokalne pohrane.

Kandidat uklanja čitanje profila sa sažetka Treninga i zadržava ga za Opremu, Trendove, Running Economy i ECG. Pri izravnom ulasku u Laboratorij ostaje postojeće dnevno čitanje nakon prikaza arhive. Navigacija u testovima nije pokretala novi ručni POST za osvježavanje. Bez izravnog spajanja na Garmin i bez promjene zaštićenog poslužiteljskog ugovora nije moguće jamčiti nula vanjskih poziva pri svakoj praznoj predmemoriji. Za takvo jamstvo potrebno je posebno odobriti način rada poslužitelja u kojem bi te rute vratile lokalne podatke ili izričitu poruku da podaci još nisu dostupni. MCP-12 i njegov desetominutni raspored ostali su nepromijenjeni.

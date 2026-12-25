# GPS — Frontend Performance & Architecture 1.0

25. prosinca 2026. · Garmin Performance Studio · Kandidat `GPS-20261225-frontend-02` · Usporedba s `GPS-20261225-ui-unified-01`

**Izdanje je pripremljeno za pregled bez produkcijske aktivacije.** Uključuje sučelje i poslužiteljski dio. Prvi statički prijedlog zamijenjen je ovim paketom. Oznaka 1.0 opisuje zahvat. Brojevi aplikacije i API-ja ostali su isti.

## Sažetak

- **Prehrana.** Rani je kandidat usporio otvaranje dnevnika. Prehrana sada odgađa učitavanje koda navigacije treninga i pripadajućeg CSS-a. Prvi prikaz preuzima 27,3 % manje JS-a i 32,6 % manje CSS-a. U deset izmjeničnih parova bio je brži na usporenom Android profilu u 10/10 pokušaja, s medijanom 885 → 852 ms. Desktop 196 → 195 ms predstavlja zanemarivu razliku.
- **Veliki popisi.** Na Android profilu 750 namirnica otvara se za 1.458 umjesto 2.379 ms, poboljšanje 38,7 %. Za 400 dodataka poboljšanje je 21,7 %, za popis 1.000 aktivnosti 6,4 %. Cilj od 25 % postignut je za katalog namirnica na oba profila. Nije dosegnut za sve alate.
- **Odaziv.** Pretraga 750 namirnica traje 130 umjesto 234 ms. Promjena datuma traje 189 ms, otvaranje dodavanja obroka do prikaza pretrage 146 ms. Potonje je sporije od početnih 114 ms. Vraćanje punog popisa nakon brisanja upita i dalje prelazi 200 ms, uz pad s 1.364 na 427 ms za namirnice i sa 779 na 410 ms za dodatke.
- **Ostale kartice.** Sve prenose manje početnog JS-a i CSS-a. Training & Load ima jedan lokalni zahtjev manje pri prvom otvaranju. Hladno otvaranje Pregleda bilo je 31 ms sporije na mobilnom profilu, a Laboratorija 11 ms sporije na desktopu. Najveći opaženi pomak sadržaja CLS iznosio je 0,0190 prema ranijih 0,0163. Potpuno uklanjanje pomaka sadržaja nije potvrđeno.
- **Grafovi i memorija.** Proučeni grafikoni ponovno koriste platno i oslobađaju ga pri zatvaranju. Prikaz 365 dana HRV-a na mobilnom profilu pao je sa 166 na 67 ms. Nakon 600 ciklusa broj DOM čvorova i slušatelja je stalan. Ukupna JS memorija u redovnom Chromiumu raste na obje verzije. Izdvojena provjera pokazuje velik utjecaj kompiliranog koda.
- **MCP‑12.** U kandidatu je uveden isključivo lokalni odgovor za Garminove podatke iz sučelja. Instalirani MCP klijent u pozadini daje prednost podacima otvorenog alata čim su poslovi dopušteni. Nije mijenjan desetominutni ritam. Vrijeme čekanja na mrežu i sljedeći ciklus nije obuhvaćeno simulacijom redoslijeda.
- **Prije odluke o objavi** provjeriti je li prihvatljivo da potpuni inventar opreme i osobni rekordi ostanu nedostupni bez provjerljivih MCP podataka. Učinak na fizičkom Androidu, stvarnu kameru i žive vanjske usluge nije ispitan.

## Polazište i način mjerenja

- Prije zahvata provjereni su posluženi HTML, privatni manifest, lokalni statički sadržaj i zapis aktivnog izdanja u Wikiju. SHA-256 posluženog HTML-a bio je `c8c15b4720ff5e73c9f6aa27e94f693d666cf6b0f24c02bd76c509d0ea90dd25`. Grana `gps/frontend-performance-20261225` krenula je od `b334567d`.
- Prva mjerenja napravljena su prije izmjene koda na zasebnom buildu tog commita. Budući da ponovno generirani resursi imaju različite otiske, u glavnim tablicama su usporedna mjerenja točnih označenih paketa. Stari je ponovno poslužen iz izolirane kopije. Preko lokalnog HTTP-a provjeren je svaki bajt 194 datoteke kontrole i 216 datoteka kandidata. Paket koristi točno ispitani označeni build.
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
| Desktop · Pregled | 258 | 268 | +3,9 % | 100 | 104 | +4,3 % |
| Desktop · Training & Load | 258 | 259 | +0,1 % | 103 | 84 | −17,7 % |
| Desktop · Prehrana | 198 | 198 | +0,3 % | 88 | 83 | −5,0 % |
| Desktop · Laboratorij | 174 | 185 | +6,3 % | 59 | 70 | +18,6 % |
| Android ×4 · Pregled | 1.244 | 1.275 | +2,5 % | 523 | 556 | +6,4 % |
| Android ×4 · Training & Load | 1.226 | 1.181 | −3,7 % | 440 | 426 | −3,3 % |
| Android ×4 · Prehrana | 894 | 861 | −3,7 % | 351 | 332 | −5,2 % |
| Android ×4 · Laboratorij | 781 | 778 | −0,4 % | 287 | 292 | +1,6 % |

Početno preuzimanje na desktopu, prikazano kao prije → poslije. JS i CSS su raspakirane tisuće bajtova. Mrežni JS uključuje zaglavlja koja preglednik uračunava u transferSize. Zahtjevi obuhvaćaju lokalni API do 300 ms nakon spremnosti.

| Izravni ulazak | JS, kB | CSS, kB | Mrežni JS, kB | API, prazna | API, topla |
|---|---:|---:|---:|---:|---:|
| Pregled | 775,9 → 722,0 | 301,6 → 282,2 | 288,6 → 276,2 | 5 → 5 | 5 → 5 |
| Training & Load | 775,9 → 466,9 | 301,6 → 202,6 | 288,6 → 179,0 | 5 → 4 | 5 → 4 |
| Prehrana | 618,9 → 449,7 | 267,1 → 180,1 | 228,8 → 168,2 | 3 → 3 | 3 → 3 |
| Laboratorij | 775,9 → 501,6 | 301,6 → 202,6 | 288,6 → 191,7 | 2 → 2 | 2 → 2 |

U oba paketa ostaju svi moduli. Cijeli označeni statički sadržaj iznosi 5.700.927 → 5.717.078 B, uključujući ikone i datoteke za izvanmrežni rad. Broj datoteka raste sa 194 na 216 zbog odgođenog učitavanja. Veličina cijelog paketa razlikuje se od količine potrebne za prvi prikaz.

### Dodatna provjera prvog ulaska u Prehranu

Deset izmjeničnih parova s praznom predmemorijom po profilu. Redoslijed stare i nove verzije obrnut je u svakom idućem paru. Vrijeme je medijan u ms. Posljednji stupac pokazuje u koliko je parova kandidat bio brži.

| Profil | Cache | Prije | Poslije | Promjena | Brži parovi |
|---|---|---:|---:|---:|---:|
| Desktop | prazan | 196 | 195 | −0,6 % | 6/10 |
| Android ×4 | prazan | 885 | 852 | −3,7 % | 10/10 |

## Odaziv i veliki popisi

| Radnja | Desktop, ms | Android ×4, ms |
|---|---:|---:|
| Promjena datuma Pregleda | 38 → 38 | 202 → 189 |
| Dodaj unos do prikaza pretrage | 31 → 28 | 114 → 146 |

Najveći zabilježeni CLS u svim probama učitavanja bio je 0,0163 → 0,0190. Mjera ne obuhvaća svako programsko pomicanje stranice.

Veliki popisi koriste pet zasebnih ponavljanja po profilu. Pretraga uključuje zamjenu rezultata i dvije slike preglednika. Otvaranje počinje navigacijom, a brisanje upita ponovno prikazuje puni popis. Za 1.000 simuliranih aktivnosti postojeći API prikazuje 50 redaka po stranici. Poslužiteljsko vrijeme na stvarnoj arhivi nije izmjereno.

| Popis | Otvaranje, ms | Promjena | Pretraga, ms | Brisanje, ms | Izbornik, ms | Slušatelji |
|---|---:|---:|---:|---:|---:|---:|
| Desktop · 750 namirnica | 527 → 340 | −35,5 % | 49 → 42 | 209 → 78 | 45 → 49 | 1.724 → 207 |
| Desktop · 400 dodataka | 356 → 269 | −24,4 % | 47 → 46 | 129 → 63 | 50 → 50 | 1.020 → 203 |
| Desktop · 1.000 aktivnosti | 319 → 301 | −5,6 % | 47 → 47 | 49 → 49 | — | 344 → 314 |
| Android ×4 · 750 namirnica | 2.379 → 1.458 | −38,7 % | 234 → 130 | 1.364 → 427 | 45 → 46 | 1.724 → 207 |
| Android ×4 · 400 dodataka | 1.601 → 1.254 | −21,7 % | 93 → 57 | 779 → 410 | 49 → 49 | 1.020 → 203 |
| Android ×4 · 1.000 aktivnosti | 1.265 → 1.184 | −6,4 % | 59 → 59 | 80 → 65 | — | 344 → 314 |

## Grafikoni

Promjene razdoblja na već otvorenom grafu završavaju na drugoj animacijskoj slici. U prvoj tablici medijan obuhvaća 32 promjene nakon zagrijavanja. Brojevi zamjena odnose se na svih 36 promjena. Na kraju se provjerava ostaje li platno u zatvorenom alatu.

| Alat | Prije, ms | Poslije, ms | Promjena | Zamjene platna | Platno nakon zatvaranja |
|---|---:|---:|---:|---:|---:|
| Desktop · Endurance Score | 32 | 32 | +0,0 % | 36 → 0 | 1 → 0 |
| Desktop · Running Tolerance | 32 | 32 | +0,0 % | 36 → 0 | 1 → 0 |
| Android ×4 · Endurance Score | 60 | 39 | −35,0 % | 36 → 0 | 1 → 0 |
| Android ×4 · Running Tolerance | 66 | 46 | −30,3 % | 36 → 0 | 1 → 0 |

Prikaz serije od 365 dana s poznatom prazninom, odvojeno po rasponu u ms. Zadnja ćelija uključuje prvo stvaranje od ukupno 24 prikaza. Prvi prolaz nije u medijanima.

| Serija | 7 dana | 28 dana | 90 dana | 365 dana | Stvorene instance |
|---|---:|---:|---:|---:|---:|
| Desktop · masa, kg | 33 → 33 | 33 → 33 | 33 → 33 | 34 → 34 | 24 → 1 |
| Android ×4 · masa, kg | 34 → 33 | 50 → 34 | 67 → 51 | 134 → 67 | 24 → 1 |
| Desktop · HRV, ms | 33 → 33 | 34 → 34 | 33 → 33 | 34 → 33 | 24 → 1 |
| Android ×4 · HRV, ms | 49 → 33 | 50 → 34 | 67 → 34 | 166 → 67 | 24 → 1 |

ECharts se učitava preko echarts/core. Registar sadrži potrebne serije, komponente i CanvasRenderer. Paket EChartsa ostaje 616,7 kB. Upozorenje o veličini ostaje i za RunAnalysis od oko 582 kB. Provjere obuhvaćaju 365 redaka, nulu, nedostajuća mjerenja, promjenu širine, tipkovnicu, zadnje stvarno vaganje, CSV i povratak na odabrano razdoblje.

## Memorija

Nakon prisilnog čišćenja memorije u Chromiumu, u MB. Prvi niz otvara četiri glavne kartice kroz 40 ponavljanja poslije zagrijavanja. Drugi niz mijenja datume, pretražuje, otvara dijaloge i vraća se u dnevnik s drugom otvorenom karticom.

| Proba | Prije, MB | Poslije, MB | DOM na kraju | Slušatelji na kraju |
|---|---:|---:|---:|---:|
| Desktop · 10. i 40. ciklus | 6,49 → 6,63 | 6,38 → 6,54 | 8.247 → 7.871 | 438 → 452 |
| Android ×4 · 10. i 40. ciklus | 6,52 → 6,66 | 6,40 → 6,56 | 8.254 → 7.878 | 438 → 452 |
| Dvije kartice · 40. ciklus | 10,63 | 10,41 | 8.822 → 8.586 | 463 → 478 |
| Dvije kartice · 100. ciklus | 11,29 | 11,19 | 8.834 → 8.586 | 463 → 478 |
| Dvije kartice · 300. ciklus | 12,40 | 12,36 | 8.874 → 8.586 | 463 → 478 |

Za oba paketa na 40., 100. i 300. ciklusu nije zabilježen nijedan preostali graf ni nedovršeni zahtjev. Broj elemenata spojenih na dokument bio je 3.193 → 3.108 na 40. ciklusu i 3.193 → 3.108 na 300. ciklusu.

### Razdvajanje rada aplikacije i kompilacije u pregledniku

U dodatnoj probi 600 ciklusa promjene datuma, tri druga prikaza i povratka u Prehranu radnje su se pokretale u stranici. Svaki peti ciklus uključio je izbornik, dijalog i pretragu. Mjerenje je slijedilo nakon čišćenja memorije svakih 60 ciklusa. Dijagnostički rad bez JIT-a isključivo je test preglednika. Aplikacija u redovnom radu ne isključuje JIT i ne pokreće prisilno čišćenje memorije.

| Mjerenje | Aktivna kontrola | Kandidat |
|---|---:|---:|
| JS memorija nakon 60 i 600 ciklusa, MB | 9,35 → 11,41 | 9,31 → 11,29 |
| DOM čvorovi nakon 60 i 600 ciklusa | 8.747 → 8.747 | 8.525 → 8.525 |
| Slušatelji nakon 60 i 600 ciklusa | 451 → 451 | 466 → 466 |
| Rast kategorije kompiliranog koda, B | 1.948.164 | 1.841.192 |
| Bez JIT-a nakon 120 i 600 ciklusa, B | 6.191.324 → 6.195.232 | 6.139.220 → 6.145.988 |

U kandidatu je izmjereni rast kategorije kompiliranog koda približno 93 % ukupnog prirasta JS memorije. Mjerenja se oslanjaju na dvije tehnike preglednika, pa je taj omjer procjena. Bez JIT-a ostalo je oko 6,8 kB dodatnog zauzeća između 120. i 600. ciklusa. Broj slušatelja u kandidatu viši je za 15, a u ponavljanjima je stalan. Nema dokaza da se pri svakom otvaranju gomilaju DOM elementi i slušatelji. Ukupni rast memorije u redovnom Chromiumu nije uklonjen.

U dodatnoj provjeri po 85 prolaza punim katalozima broj čvorova i slušatelja kroz zadnjih 80 ponavljanja ostao je na 24.862 i 222 za namirnice te 24.520 i 221 za dodatke. Nakon čišćenja memorije porast od 11. do 85. ponavljanja iznosio je 187 i 194 KiB. Snimke pokazuju zadržavanje prethodnog popisa u Svelteu, kompilirani kod i zapise preglednika. Rezultati pokrivaju testirano trajanje i sintetičke podatke. Ne dokazuju stabilnost kroz više dana na telefonu.

## Promjene u kodu

| Područje | Promjena i provjera |
|---|---|
| Navigacija i Svelte | Za četiri kartice služi jedna komponenta DashboardTabs s aktivnim stanjem i upravljanjem fokusom. Zadržane su adrese, tipkovnica i postojeći izgled. PanelNotice nudi ponovni pokušaj učitavanja. Učitavanje napuštenog Pregleda s pogreškom više ne zadržava Trening. |
| Pregled i Trening | Pregled učitava svoj modul pri prvom otvaranju. Velike serije koriste zamjenu cijelih podataka bez dubokog praćenja svake točke. Nepromijenjeni kalendar se ne gradi ponovno. Kod kasnijeg dolaska današnjeg statusa čuva se samo dan koji je korisnik odabrao. |
| Laboratorij | Arhivski prikaz učitava se odvojeno. Odabrane datoteke ostaju u memoriji, uključujući PDF odabran tijekom učitavanja. Za analizu je i dalje potrebna privola. Revizija arhive provjerava se i između početnog čitanja i registracije slušatelja druge kartice. |
| Prehrana | Katalog namirnica i dodataka dijeli Svelte pretragu, izbornik, potvrdu i dugi pritisak. Slušatelji prekida pritiska postoje samo tijekom geste. Dodatni prikazi mikroelemenata i potrošnje otvaraju se na zahtjev. Izračun kvalitete kataloga čeka otvaranje te sekcije. |
| Zajednički dijelovi | Postojeći mehanizmi datuma, navigacije, poruka i dijaloga prošireni su bez zamjene cijele aplikacije. Svelte koristi `$state`, `$derived` i `$state.raw` za odgovarajuća stanja. Formatiranje brojeva dijeli isti Intl.NumberFormat uz istu preciznost. Nema nove biblioteke ni SQLite sheme. Podaci profila za lokalni prikaz opisani su niže. |
| Ograničenja migracije | Zadržani su dijelovi imperativnog prikaza, posebno složenije uređivanje arhive i specifične forme. Eksperiment s automatskim skrivanjem nevidljivih redaka uklonjen je jer posljednji red nije uvijek bio dostupan. Usporedba aktivnosti zadržava stranicu od 50 redaka i poslužiteljski upit. Nema novog radnika za fotografije. Test prijenosa i otvaranja galerije ne mjeri trošak stvarne kamere i ne opravdava samostalno takvu promjenu. |

## Lokalni zahtjevi i svježina

Izolirani pokusi iz prve etape mjere pojedinačne situacije. Dodatna lokalna provjera stanja u drugoj etapi moguća je kad poslužitelj pošalje oznaku praćenja aktivnog alata.

| Kontrolirani slijed | Prije | Poslije |
|---|---:|---:|
| Šest istodobnih čitatelja za svaku od četiri podržane GET rute | 24 | 4 |
| Prvo otvaranje sažetka Treninga, lokalni zahtjevi | 5 | 4 |
| Promjene DOM-a pri istim podacima kalendara | 378 | 165 |
| Zakašnjeli završetak osvježavanja nakon prelaska u zalihe, čitanja zaliha | 2 | 0 |

Učitani podaci ostaju u postojećoj ograničenoj memorijskoj predmemoriji s istekom i provjerom revizije. Čitatelj može otkazati svoje čitanje, a zajednički zahtjev prekida se nakon odustajanja posljednjeg čitatelja. Neuspješno osvježavanje postojećeg prikaza označava posljednje dostupne podatke. Ručni zahtjevi dijele isti postupak i ne pretvaraju odbijenu obnovu u novi završeni ciklus. Za drugu karticu prenosi se signal o promjeni bez sadržaja nalaza.

## Redoslijed i svježina MCP‑12

**Novi dohvat Garminovih podataka u Studiju prolazi samo kroz instalirani MCP klijent.** Lokalni odgovori ostaju dostupni za potvrđenog vlasnika. Ako lokalni zapis nedostaje, alat pokazuje nedostupnost ili posljednji provjereni podatak. Nedostupnost ne znači nulu. Datum bez mjerenja ne dobiva interpolirani podatak. Pristup ranijim lokalno spremljenim mjerenjima ostaje očuvan uz postojeću provjeru vlasništva.

| Situacija | Ponašanje kandidata |
|---|---|
| Otvaranje alata | Lokalni GET može nositi samo dopuštenu oznaku alata. Radnik pamti najviše jednu kratkotrajnu oznaku po registriranom poslu. GET ne budi radnika, ne mijenja trajni red i ne pokreće Garminov poziv. |
| Aktualni datum | Aktivni alat provjerava lokalnu oznaku revizije. Nakon promjene ponavlja potrebna čitanja za vidljivi dan. Običan prvi prikaz koristi već učitanu oznaku, uključujući odgovor prije popunjavanja polja datuma. |
| Promjena kartice ili povratak | Odvojene kartice prate vlastite revizije. Skrivena kartica, rad bez veze i odabrani raniji datum ne ispituju redovito stanje radnika. Povratak iz predmemorije preglednika provjerava stanje. |
| Zaštita unosa | Otvoreni uređivač zadržava unos. Odabrani ECG ostaje odabran samo za istog vlasnika, identifikator i datum. Pri promjeni vlasnika očitanje se uklanja. |
| Red čekanja | Potvrda identiteta ima prvenstvo. Redovni ciklus bira samo već prihvatljive poslove. Nakon najviše dva preskakanja najstariji posao dobiva termin. Ako su oba spremna, popis ECG-a prethodi signalu, a današnji sažetak jučerašnjem. |
| Granice | Raspored provjere ostaje 600 s. Čuvaju se postojeća pauza, odbijanja, ponovni pokušaji, razmaci od 30 s i dopuštenih 10 s nakon dokazano pojedinačnog čitanja. Ručna obnova prolazi kroz postojeće zaštite. Trajanje ciklusa i vrijeme do idućeg dostupnog odgovora mogu biti dulji. |

### Koji podaci dobivaju prednost

| Vidljivi alat | Pozadinski izvori s prednošću kad dospiju |
|---|---|
| Pregled | Dnevni sažetak, san, puls, stres i Body Battery, koraci, HRV, hidracija, prethodni sažetak, aktivnosti, postavke |
| Prehrana, dnevnik, energija i trendovi | Dnevni sažetak, masa, aktivnosti, hidracija. Katalog i lokalno uređivanje ne traže obnovu Garmina. |
| Trening, opterećenje i status | Trenažni status, aktivnosti, spremnost, zone pulsa |
| Aktivnosti, analiza i usporedba | Novije aktivnosti i zone pulsa |
| Spremnost | Rezultati spremnosti, san, HRV i stres |
| Health Status i Pulse Ox | Puls, zasićenost kisikom, HRV, san, stres |
| ECG | Popis i detalj signala |
| Hill Score, Endurance i Running Tolerance | Vlastiti posao pojedinog alata |
| Ekonomičnost i VO₂ Max | Ekonomičnost, masa i sastav tijela odnosno VO₂ i postavke profila |
| Profil, oprema i trendovi treninga | Masa, aktivnosti, VO₂, sastav tijela, predviđanja utrka i postavke |
| Laboratorij | Nema prioriteta za Garmin. |

**Što se stvarno promijenilo u broju poslova.** Proširena konfiguracija sa 21 prelazi na 24 registrirana posla. U osnovnoj konfiguraciji broj raste s 15 na 18. Nova tri su postavke profila najviše jednom dnevno te procjene utrka i sastav tijela najviše jednom na sat u redovitom radu. Taj je dodatak potreban jer je raniji dohvat profila iz prikaza uklonjen. Ne dodaju se tri zahtjeva pri svakom otvaranju ni svakih deset minuta. Izvor se ispituje ovisno o dospijeću, vezanom profilu i zaštitama. Stabilne lokalne projekcije čuvaju se pod postojećim korijenom privatnog profila. Za postavke se trajno čuva izvedeni ključ za isti profil, bez imena. Nema nove SQLite sheme ni promjene autentifikacije.

**Kontrolirani pokus redoslijeda.** Test `test_same_jobs_same_spacing_quicker_requested_result` uspoređuje ista 24 spremna posla, s već potvrđenim vlasnikom i konzervativnim razmakom od 30 s. Nakon 100 dojava interesa za VO₂ prvi termin tog posla pomaknut je sa 660. sekunde na početak ciklusa. Obje simulacije imale su 24 izvršenja i identične termine od 0 do 690 s. Mjeri se red čekanja u simulaciji, bez vremena do pokretanja ciklusa ili trajanja mrežnog odgovora. Iz tog se broja ne može zaključiti koliko fizičkih HTTP poziva instalirani klijent interno radi.

Posebnih 11 provjera u `tests/test_mcp_refresh_priority.py` uključuje promjenu interesa tijekom ciklusa, istek interesa, pauzu, nepoznate oznake, zaštite, buduće rokove, ovisnosti i potvrđenu prazninu. Dva su nova testa prvo pala kada je stari rok detalja imao prioritet pred dospjelim popisom ili se čekalo popis koji još nije dospio. Oba prolaze nakon popravka.

**Granice svježine.** Oznaka revizije označava uspješnu objavu iz grupe izvora ili potvrđeno uklanjanje podataka. Ne uspoređuje svako polje za jednakost. Ponekad će se lokalni prikaz ponovno provjeriti i kad su brojke iste. Lokalni zahtjev nema jamstvo trenutačnog novog mjerenja. Redovni radnik nema općenit posao za dopunu svake povijesne praznine. Postojeće izričite radnje za povijest ostaju zasebne. Ova provjera nije povlačila povijesne zapise.

### Što instalirani MCP može prenijeti

Lokalno se mogu prikazati vezani podaci aktivnosti i opreme po aktivnosti. Instalirani `get_gear` za potpuni inventar interno radi više zahtjeva i potiskuje dio pogrešaka, što bi moglo sakriti i ograničenje izvora. Zato nije uključen kao pozadinski izvor kompletnog inventara. `get_personal_record` nema potvrđeni status prihvaćanja i vrstu aktivnosti koje traži postojeći prikaz. Potpuni inventar i osobni rekordi zato mogu ostati nedostupni. To je ograničenje funkcionalne jednakosti s prijašnjim profilom.

Nisu rekonstruirani nedostajući datumi i nezaokružene vrijednosti fiziološke dobi ni svi osobni pragovi za Health Status. Nedostupni dijelovi ne popunjavaju se izravnim upitom Garminu. Stvarni opseg ovisi o mogućnostima instaliranog klijenta, potvrdi vlasnika i dostupnim mjerenjima. Za prikaz se i dalje smiju koristiti prethodno pohranjeni, vlasnički provjereni lokalni podaci. Izvorna pravila izračuna, jedinice i pravilo završetka grafikona na zadnjem mjerenju ostali su na snazi.

## Regresijska provjera i uzroci padova

| Provjera | Rezultat |
|---|---|
| TypeScript i Svelte | `pnpm check` bez pogrešaka i upozorenja. Vite build prolazi uz upozorenje o velikim paketima. |
| Node | 204/204 uspješne provjere, uključujući samostalne izvanmrežne prikaze. |
| Python | 2.043/2.043. Prvi kandidat imao je 15 početnih odstupanja među 2.029 testova. Šest je bilo ponovljivo na obje verzije. |
| Izdavanje | 20/20 na testnim podacima. Dodatna statička provjera recepta, promjena poslužitelja i nepromijenjenog ugovora OpenAPI. |
| Prva kontrola u Chromiumu | 2.225 scenarija. Prošlo je 1.844, palo 367, a 14 uvjetno preskočenih prošlo je zasebno. |
| Prvi kandidat | 2.241 scenarij, 1.875 uspješnih i 366 padova. U usporedbi s dopunjenom kontrolom bilo je 361 zajedničko odstupanje. |
| Razvojni prolazi | 2.220/2.246 i 2.243/2.250. Potom 2.248/2.251 i 2.245/2.252 tijekom dopune testova. |
| Završna konfiguracija | Chromium, pet radnika. Od 2.252 scenarija njih 2.251 prošao je odmah, a posljednji pri jedinom dopuštenom ponavljanju. Nema preostalih padova ni preskočenih provjera. Pri zatvaranju profila nakon obnove nacrta fokus se jednom nije vratio na gumb. Provjera je prošla pri ponavljanju i 10/10 puta u zasebnom prolazu. Uzrok prvog pada ostaje nepotvrđen. |
| Više preglednika | 54/54 na Chromiumu, Firefoxu i WebKitu. Dodatno 30/30 u pet ponavljanja šest provjera svježine u WebKitu i 30/30 ponavljanja navigacije, datuma, grafikona i PDF-a u Chromiumu. Svih 64 scenarija u četirima datotekama koje su čitale datum na početku prošlo je uz potvrdu dostupnosti datuma. |
| Dodatne provjere | 19/19 scenarija performansi te 4/4 usporedbe. Obuhvaćaju 160 kombinacija kašnjenja i grešaka, 20 otvaranja i zatvaranja grafikona, prekid veze, galeriju na dvije širine i duge cikluse. Usporedba koristi dvije mjerene iteracije po profilu nakon zagrijavanja. |
| Prikaz | 21 par snimki na širinama 320, 390 i 1.366 px s poravnatim položajem i izuzetom oznakom izdanja. Svi provjereni tekstovi i položaji se podudaraju. U 17 parova nema druge razlike, u četiri je različito 6, 9, 17 ili 36 piksela. U svih 21 parova nema pogrešaka stranice ni zahtjeva za upis. |

U `mjerenja/regression2.csv` sačuvani su odvojeni ishodi glavnih prolaza po datoteci. Zbrojevi se ne uspoređuju kao da se svaki test izvršavao pod istim nazivom u svim verzijama. Skupovi se preklapaju. Izdvojene provjere ne brišu početne pogreške.

### Što je bilo pogrešno u aplikaciji

- U Prehrani su i zatvoreni dijelovi obrasca stvarali stotine skrivenih stavki. Prvi pokus s velikim katalozima skrivao je dio radnji ili upozorenja izvan vidljivog područja. Sada su svi nazivi, gumbi i upozorenja o niskim zalihama odmah dostupni, a dodatni se podaci pripremaju u skupinama po deset redaka pri približavanju vidljivom području ili dobivanju fokusa. Provjeren je pristup zadnjem retku i upozorenju u sredini popisa.
- Nakon brzog zatvaranja i otvaranja kalendara zakašnjeli događaj zatvaranja mogao je isprazniti ponovno otvoreni dijalog. Zatvaranje sada provjerava aktualno stanje.
- Pozadinska obnova profila mogla je zamijeniti ručno odabrani ECG. Odabir, graf i fokus ostaju za isti profil, datum i identifikator. Odgovor drugog vlasnika odbija se i kad je identifikator jednak.
- Prva lokalna oznaka mogla je stići prije nego što se prikaz pokrenuo. Provjera sada uzima u obzir početni datum, a redovito otvaranje stranice više ne koristi isti postupak kao povratak iz predmemorije preglednika.
- Učitavanje s napuštene kartice, zakašnjeli današnji status treninga i laboratorijski odgovor iz druge kartice više ne preuzimaju korisnikov novi izbor. Za PDF odabran tijekom učitavanja zadržana je obvezna potvrda.

### Što je zahtijevalo promjenu provjere

- Neki su testovi tražili uklonjene elemente starog Pregleda, 15 umjesto 19 alata, prijašnja imena polja, stari raspored dodataka i stare tekstove potvrde. Za uklonjeno sučelje provjere su prenesene na stvarne radnje aktivnog prikaza V1, među njima rijetki nizovi, izvoz CSV-a, bilješke, tipkovnica i očuvanje datuma. Time se mijenja sadržaj dijela skupa. Stari prikaz nije ponovno uveden.
- Laboratorijski i prehrambeni testovi pretpostavljali su praznu bazu ili isti broj verzije dok je drugi radnik spremao promjene. Sada za takve slučajeve koriste zasebne baze. Dvije kartice unutar istog scenarija i dalje dijele istu bazu. Slučajevi s PDF-om i AI-jem koriste simulirane odgovore i provjeravaju privolu.
- Arhive za Endurance, Running Tolerance i Pulse Ox dobivale su mjerenja bez potvrđenog vlasnika. Usklađen je sintetički profil. Negativna provjera skrivanja podataka drugog vlasnika ostaje aktivna. U Pythonu su izolirani korijeni privremenih arhiva i stanje MCP klijenta, usklađen broj poslova i potvrđena razlika između nepostojeće verzije recepta (404) i nove varijante s arhiviranim sastojkom (409) uz provjeru da upisa nema.
- Neki su testovi čitali prazan datum tijekom pokretanja, upućivali naredbu prije završetka animacije ili tražili novi odgovor dok prethodni još nije isporučen. Čekaju stvarno stanje sučelja ili dovršeno čitanje. Jedan je raniji pristup testnom poslužitelju pao s `ERR_NO_BUFFER_SPACE`. Nije promijenjena mrežna konfiguracija računala.
- Test kupovine čitao je prvo mjesto u popisu drugih radnika umjesto jedinstvene spremljene stavke. Provjera izdvojene baze pokazala je ispravnu količinu 32, pakiranje 8 i verziju 3. Nakon provjere identiteta stavke u istom paralelnom pokusu prolazi 10/10 umjesto 5/10. Tri Python testa imala su po jednu nezatvorenu vezu s bazom u memoriji. Nakon izričitog zatvaranja broj tih upozorenja je nula.
- Prilikom preklapanja rada na testovima s pokretanjem Playwrighta zabilježeno je i odstupanje zbog promijenjenog naziva scenarija koji radnik više nije mogao naći. Završni se skup izvršava nakon zaključenja testnih izvora.
- U jednom prolazu već pokrenuti radnici učitali su stariju verziju pomoćne datoteke. Četiri provjere zato nisu pronašle novo izvoženu funkciju za datum. Jedna provjera ranije je čitala dnevnik s praznim datumom. U čistom ciljanom pokretanju prošla su sva 64 scenarija iz četiri pogođene datoteke. Početni prikaz dnevnika bilješki jednom se nije učitao, a ponavljanje je prošlo 10/10. Uzrok tog povremenog pada nije potvrđen.
- U jednoj izoliranoj provjeri promijenjena je varijabla LOCALAPPDATA prije drugog poziva pokretača py. Windowsov upravitelj Pythona stvorio je zaseban 3.14.11 u testnoj mapi i privremeno promijenio registraciju. Obnovljena je postojeća registracija Pythona 3.14.7 i potvrđene su putanje. Privremena kopija nije u Gitu ni ZIP-u. Završne provjere koristile su izvorni Python 3.14.7.
- U provjerama odgođene pripreme obroka spremanje je moglo završiti prije predviđenog zadržavanja odgovora. Ruta se sada presreće prije otvaranja stranice, uz isključen service worker samo za te kontrolirane scenarije. Uzrok samog promašenog presretanja nije potpuno utvrđen. Instalacija PWA-a, prijelaz izdanja, navigacija bez mreže i oporavak ispituju se u vlastitim scenarijima.

**Opseg zaključka.** Izvršene su automatizirane provjere Pregleda i Tijeka dana, treninga, aktivnosti, analiza, prehrane i laboratorija. Provjerene su simulacije ponoći u Zagrebu, promjene datuma, istodobnih kartica, prekida interneta, ponovljenih radnji, dozvola, kamere, barkoda i AI odgovora. Ne može se zaključiti da su fizički uređaj, stvarna kamera, udaljeni AI, stvarne Garminove kvote ili svi korisnički povijesni izračuni provjereni. Kandidat nije čitao korisničku bazu za usporedbu.

## Paket i uvjeti objave

Jedan paket `GPS-20261225-frontend-02.zip` zamjenjuje raniji prijedlog. Sadrži označeni statički sadržaj, četrnaest poslužiteljskih datoteka, zakrpu koda i testova, otiske, recept, predložak plana i mjerenja. Otisak ulaznog HTML-a je `fbf8e9e519c026cb53e79f555357cafdc4d615be16a243a7256e217acf313a38`. Otisak OpenAPI odgovara prethodnom izdanju. Pri probnoj provjeri povezani su točni otisci 518 ulaznih datoteka, 216 isporučenih resursa i 14 promjena poslužitelja.

Aktivacija zahtijeva jedno ponovno pokretanje kroz `scripts/studio_release/production_publish.py`, provjeru neposrednog roditelja i živog procesa te potvrdu točnog plana. Predložak nema identitet aktivnog procesa ni odobrenje. Službeni postupak prebacivanja i povrata nije izveden na produkciji. Nakon pauze od 08:40 do 10:11 po zagrebačkom vremenu vraćen je redovan rad izdanja GPS-20261225-ui-unified-01. Provjereni su poslužena oznaka, HTML i OpenAPI prema privatnom manifestu, 21 registrirani posao, neaktivna pauza i čista zaštita izvora.

## Zašto je bilo 2.225 Playwright provjera i što se promijenilo s Garminom

**Broj 2.225 bio je broj pokrenutih ili registriranih scenarija u kontrolnom skupu.** Jedan test može se ponoviti za više širina zaslona, razdoblja i redoslijeda odgovora. Broj ne govori koliko različitih funkcija postoji u Studiju, koliko je provjera uspjelo ni koliko je puta kontaktiran Garmin. U prvom prolazu prošle su 1.844 provjere, 367 ih je palo, a 14 je bilo uvjetno preskočeno. Tih 14 zasebno je prošlo uz ispravnu testnu konfiguraciju. Izvorni rezultati nisu prepisani naknadnim prolazima.

**Zašto je raniji zaključak o Garminu bio opravdan.** Aktivna kontrola i prvi kandidat slali su lokalni GET za dnevni pregled i profil. Na poslužitelju su `get_dashboard` i `get_garmin_profile` mogli kroz `build_dashboard` i `safe_garmin_connect_profile_call` potražiti podatak izvan lokalne predmemorije. Parametar `force=false` isključivao je prisilnu obnovu, ali nije zabranjivao taj dodatni dohvat. Sama izmjena sučelja mogla je smanjiti broj zahtjeva, a tadašnje ograničenje rada na poslužitelju sprječavalo je zatvaranje te putanje.

**Nakon dodatnog odobrenja za MCP‑12** u kandidatu je promijenjen i poslužiteljski dio. Aktivni ASGI životni ciklus postavlja lokalni način čitanja za Garmin. Obični GET, uključujući `force=true`, čita potvrđeni lokalni zapis ili vraća informaciju o nedostupnosti. Otvaranje alata smije promijeniti prednost prihvatljivog pozadinskog posla. Jedini izvor novih Garminovih podataka je instalirani MCP klijent. U izolaciji je provjereno i ponašanje nakon gubitka sesije, bez pokretanja vanjskog zamjenskog izvora. Ta promjena pripada kandidatu i vrijedit će u produkciji tek nakon njegove odobrene objave.

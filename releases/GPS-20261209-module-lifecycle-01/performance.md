# Životni ciklus aplikacije i integritet podataka

Izdanje `GPS-20261209-module-lifecycle-01` aktivirano je iz commita `dd59e82bbda87be4a27fd0951916c7cf7dbf1e36`. Polazište mjerenja bilo je produkcijsko izdanje `GPS-20261209-unified-diary-plan-01` iz commita `f8e2f6f882dd3a7aec1dd3975b18f138e7c26b44`. Oznaka `approved` u podacima označava aktivirani build.

## Mjerenja

Chromium na istom računalu, 20 novih konteksta po uvjetu i izdanju. Desktop je 1440 × 900, mobilni prikaz 390 × 780. Mobilni CPU profil ima četverostruko usporenje. Spora mreža ima latenciju 80 ms, preuzimanje 750 kB/s i slanje 250 kB/s. Oba izdanja radila su s istim rasporedom demonstracijskih Garminovih odgovora. Interakcija je dovršena kad se otvori stvarni dijalog za unos ručka. Dnevnik i odabrani modul imaju zasebne provjere spremnosti. Mobilni rezultati predstavljaju emulaciju.

Vrijednosti su p50 / p95 / maksimum u milisekundama. Svaki podatkovni red u CSV-u sadrži 20 ponavljanja. CLS je bezdimenzijski. TBT zbraja trajanje iznad 50 ms po dugom zadatku. Mjera prvoga vizualnog odgovora označava prvi okvir nakon klika. Mjera korisnosti zahtijeva vidljiv sadržaj specifičan za otvoreni modul.

| Uvjet | Interakcija | Ranija produkcija | Aktivirano |
|---|---|---:|---:|
| Desktop | Otvaranje dnevnika | 389 / 432 / 703 | 372 / 404 / 478 |
| Mobilni prikaz | Otvaranje dnevnika | 389 / 408 / 410 | 373 / 377 / 379 |
| Desktop | Prehrana → Pregled | 388 / 403 / 416 | 227 / 246 / 249 |
| Mobilni prikaz | Prehrana → Pregled | 377 / 396 / 401 | 226 / 228 / 229 |
| CPU 4× | Prehrana → Pregled | 1910 / 1996 / 2252 | 373 / 775 / 889 |
| Desktop | Ponovni ulazak u Pregled | 10 / 11 / 11 | 9 / 13 / 14 |
| CPU 4× | Ponovni ulazak u Pregled | 48 / 56 / 61 | 38 / 42 / 44 |
| CPU 4× | Pregled → Prehrana | 132 / 162 / 186 | 49 / 55 / 55 |
| Desktop | Prvi ulazak u Trening | 7 / 8 / 8 | 72 / 77 / 84 |
| Desktop | Prvi ulazak u Laboratorij | 24 / 78 / 86 | 53 / 55 / 56 |
| CPU 4× | Prvi ulazak u Trening | 426 / 442 / 460 | 368 / 423 / 440 |
| CPU 4× | Prvi ulazak u Laboratorij | 315 / 339 / 352 | 274 / 309 / 323 |
| CPU 4× | Brza promjena četiri taba | 560 / 610 / 628 | 184 / 211 / 241 |
| CPU 4× | TBT otvaranja dnevnika | 378 / 406 / 429 | 206 / 218 / 262 |
| CPU 4× | Najdulji početni zadatak | 262 / 279 / 279 | 126 / 131 / 153 |
| CPU 4× | Upotrebljiv dnevnik | 1082 / 1134 / 1222 | 875 / 886 / 974 |
| CPU 4× | Otvoren unos od pokretanja aplikacije | 1417 / 1501 / 1579 | 1099 / 1111 / 1219 |
| CPU 4× | TBT prijelaza Prehrana → Pregled | 1802 / 1867 / 2163 | 384 / 439 / 519 |
| Desktop | Prvi posjet datumu | 227 / 239 / 240 | 227 / 234 / 243 |
| Desktop | Povratak na datum | 9 / 10 / 11 | 8 / 9 / 9 |
| Spora mreža | Otvaranje dnevnika | 1090 / 1107 / 1110 | 989 / 1003 / 1022 |
| Spora mreža | Novi datum neposredno nakon niza tabova | 299 / 316 / 334 | 326 / 350 / 350 |
| Spora mreža | Promjena datuma pa otvaranje Pregleda | 323 / 348 / 360 | 185 / 194 / 198 |
| Greška izvora | Dostupna lokalna akcija ponovnog pokušaja | 1431 / 1444 / 1470 | 1353 / 1364 / 1364 |
| Greška izvora | Povratak u dnevnik | 10 / 13 / 13 | 10 / 11 / 11 |

Prvi prolaz završnog sporomrežnog profila prekinuo je Chromium pri navigaciji na početni dokument s greškom `net::ERR_NO_BUFFER_SPACE`. Prvih 14 mjerenja arhivirano je zasebno. Za usporedbu je ponovljen cijeli profil u novom procesu s 20 dovršenih pokušaja.

CSV sadrži i srednje razvojne varijante, broj zahtjeva, trajanje skeletona, TBT, CLS i najveći pojedinačni zadatak. Svaki redak ima oznaku izdanja i uvjeta. [Potpuna mjerenja](benchmark.csv)

## Uzrok i odabir rješenja

1. Prvi ulazak u Pregled čekao je slijed učitavanja JavaScripta i dnevnih podataka. Renderiranje je zatim obrađivalo kartice više modula, grafikone i njihov layout prije prvog korisnog prikaza. Upiti za neovisne Garminove metrike završavali su tek po odgovoru najsporijeg izvora.
2. Sada odabir taba pokreće učitavanje potrebnog koda i dnevnog odgovora paralelno. Spremnost modula i datum prikazanog sadržaja vodi postojeća navigacija. Valjani zapis koristi se odmah. Za prethodno uspješan zapis istog datuma dopušteno je kratko osvježavanje uz lokalni status. Nakon promjene datuma učitavaju se samo podaci odabranog dana. Sekundarni moduli i zatvoreni dijelovi grafikona obrađuju se pri stvarnom otvaranju.
3. Navigacija pamti podsekciju, skrol i odabrani datum. Ponovni klik na već odabranu Prehranu otvara Moj dan. Ispravljeni su naknadno prepisivanje izričito odabrane aktivnosti, fokus pretrage u Firefoxu, pomicanje uređivača namirnice tijekom klika i otvaranje zasebnog izvještaja o zalihama pri usporenom odgovoru.
4. Usporedili smo i pripremu Pregleda dok korisnik miruje u dnevniku. U 20 uparenih ponavljanja po profilu na desktopu je medijan klika s pripremom pao s 205 na 86 ms, a uz CPU 4× s 446 na 419 ms. Cijena je jedan dodatni puni dohvat čak i ako korisnik ostane u dnevniku. U produkciji dohvat počinje na korisnikov odabir. U mjerenju je dnevni energetski sažetak imao dva čitanja izvora, a hladni Pregled 27. Zagrijani podaci vratili su nula čitanja. Brojevi vrijede za instrumentirani transport, uz zasebno simulirane Runna i proširene treninge. [Mjerenja pripreme](preparation.json)
5. U tragu CPU 4× najdulji početni layout prethodnog izdanja trajao je 233.2 ms. Uključuje otkrivanje sučelja u okviru animacije. Sada su raspored početnog zaslona, prikaz trenutačnog taba i crtanje grafikona raspoređeni po stvarnim potrošačima. [Raspodjela vremena](trace-summary.json) · [CPU flame chart](cpu-flame-chart.svg)

## Što stoji iza rezultata

Prvi ulazak u Trening i Laboratorij na brzom desktopu ima trošak inicijalizacije koji se ranije plaćao pri otvaranju Pregleda. Usporedba sva tri prva prijelaza prikazuje ukupnu cijenu i na desktopu i uz CPU 4×. Povratci na prethodno pripremljeni modul testirani su odvojeno.

| Uvjet | Tri prva prijelaza ranije | Tri prva prijelaza sada | Topli datum bez API zahtjeva | Maks. CLS tijekom promjene datuma |
|---|---:|---:|---:|---:|
| desktop | 423 / 496 / 498 ms | 353 / 371 / 386 ms | 20/20 | 6.9e-05 |
| mobile | 397 / 432 / 450 ms | 344 / 353 / 354 ms | 20/20 | 0.000387 |
| mobile-cpu | 2656 / 2755 / 3064 ms | 1017 / 1414 / 1634 ms | 20/20 | 0 |
| slow-garmin | 1454 / 1499 / 1516 ms | 1390 / 1410 / 1420 ms | 20/20 | 0.000387 |
| slow-network | 313 / 343 / 349 ms | 299 / 310 / 311 ms | 20/20 | 0.000387 |

U mobilnom profilu s usporenim CPU-om izmjeren je CLS 0 pri svim promjenama datuma. U drugim profilima najveći mali pomak dosegnuo je 0,000387 uz polazište 0,000388. CLS u CSV-u prikazuje šest decimalnih mjesta.
Do prvog otvaranja Pregleda broj API zahtjeva tijekom samog prijelaza na desktopu pao je s 7 na 3. Na sporoj mreži novi neposjećeni datum odmah nakon niza tabova trajao je 299 → 326 ms (p50). Razlika je +27 ms. Zadržali smo brži prvi prikaz, poboljšanje ukupnog puta kroz tri modula i nula zahtjeva pri povratku na datum. Za dodatno smanjenje tog preostalog kašnjenja vrijedi pratiti prijenose sekundarnog koda na sporoj vezi.


U zasebnoj provjeri na sporoj vezi izmjenjivali smo polazište i kandidata prije završne dorade statusa u katalogu 20 puta. Kod izravne promjene datuma izmjerili smo p50 od 229 → 217 ms. Kod promjene nakon više tabova izmjerili smo 418 → 419 ms. Svaka je promjena poslala jedan zahtjev za dnevnik i jedan za energiju. U trenutku prijelaza nakon tabova preklapalo se 7 → 15 prijenosa aplikacijskih datoteka. Odgovarajući rezultat cijelog višemodulskog scenarija nalazi se u tablici.

## Pouzdanost i provjere

Dijeljeni GET ima jednu uzvodnu operaciju s neovisnim otkazivanjem potrošača. Zadnji potrošač može otkazati prijenos. Upis tijekom čitanja poništava rezultat i pokreće čitanje nove verzije. Evidencija privremenih ključeva ponovljenog upisa ima gornju granicu. Potvrđena validacijska pogreška oslobađa ključ, a nepoznat ishod čuva ga za ponovni pokušaj. Promjena drugog dijela profila dopušta jedan ponovni pokušaj spremanja postavki obroka samo ako su upravo uređivane postavke identične onima s početka uređivanja. Za stvaran sukob prikazuje se poruka i čuva noviji zapis.

Garminov dohvat dijeli identične pozive, ograničava broj aktivnih radnika na 12 i ukupan broj različitih istodobnih poslova na 48. Metrike mogu pojedinačno isteći. Dnevna energija ima zaseban budžet čekanja od 0,9 s. Korisnik može otvoriti lokalni dnevnik dok vanjski servis kasni. Testovi razlikuju izmjerenu nulu, nedostupnost, istek i povratak izvora.

Na zasebnim SQLite vezama 20 puta provjerene su po tri sekvence realizacije, konkurentnog uređivanja i promjena vezanih uz kupovinu. Jedna je realizacija imala samo jedno terećenje inventara, a ponavljanje nakon izgubljenog odgovora vratilo je postojeći rezultat. Jedno poništavanje vratilo je potrošenu zalihu. Povijesna verzija recepta ostala je vezana uz plan.

Vizualne provjere uključuju prazan i popunjen dnevnik, promjenu datuma, kratki zaslon 360 × 568, povratak na skrol, smanjeno kretanje i lokalno ponovno učitavanje nakon pogreške. Dijeljeni cache i postojeći početni loading služe svim formatima zaslona.

## Provjerena isporuka

Važeći datum uz simulirani vanjski odgovor od deset sekundi ostaje dostupan nakon lokalnog vremenskog budžeta. Vrijeme do upotrebljivog dnevnika u 20 pokušaja bilo je 1228 / 1229 / 1229 ms prije i 1227 / 1229 / 1229 ms poslije (p50 / p95 / maksimum).

- Typecheck, produkcijski build i 193 Python testa — prošlo.
- Cijeli regresijski paket Chromium i Firefox — prošlo.
- Dva taba, Garmin degradacija i transakcije planiranih obroka — prošlo.
- Sva četiri produkcijska modula na lokalnoj adresi i preko Tailscalea — prošlo.
- SQLite, strani ključevi i usporedba zapisa prije i poslije — prošlo.

Svaki preglednik prošao je 221 od 221 scenarija. U scenarijima su fotografije i AI deklaracije koristile kontrolirane odgovore. Upload, obrada pogreške, oporavak, zamjena fotografije i unos bili su pokriveni bez plaćenog poziva. Stvarni uređaj i fizički prekid Garminove veze ostaju izvan opsega mjerenja. [Rezultati provjera](verification.json)

Izolirana sigurnosna kopija obuhvatila je bazu SQLite i prethodno sučelje. Na lokalnoj adresi i na Tailscaleu uspoređene su datoteke sa SHA-256 manifestom. Produkcijska baza ima verziju 17, prolazi provjeru integriteta i ima nula povreda stranih ključeva. Uspoređeni su sadržaji svih 30 nutricijskih tablica prije i poslije. Poslije ponovnog pokretanja uspješno je završilo 4 prolaza kroz sva četiri modula. [Manifest](release-manifest.json) · [Produkcijska provjera](local-activation.json)

Izmijenjeni su pokretač sučelja, navigacija, dnevni cache, API klijent, prikaz dnevnika i energije, postavke obroka, odgođeni analitički prikazi, Garminov adapter i poslužiteljski dohvat. Popis datoteka i pojedinačne izmjene dostupni su u [izvornom commitu](https://github.com/AntonioVocanec/garmin-performance-studio/commit/dd59e82bbda87be4a27fd0951916c7cf7dbf1e36).

## Status zadataka

| Zadatak | Status | Provjera |
|---|---|---|
| 1. Navigacija i spremnost modula | PASS | Povratak s valjanim podacima, prioritet vidljive sekcije, odabrani datum i skrol. Trošak prvog otvaranja Treninga i Laboratorija te sporomrežni scenarij iskazani su gore. |
| 2. Mobilna glavna nit | PASS | Usporediv CPU 4×, TBT, prvi stvarni klik i Chromeov trag obaju izdanja. |
| 3. Dijeljeni zahtjevi i cache | PASS | Neovisno otkazivanje čitača, TTL, invalidacija tijekom čitanja, dva taba i ponavljanje nakon izgubljenog odgovora. |
| 4. Garmin | PASS | Osam uvjeta s po 20 ponavljanja, vremenski budžeti po izvoru i provjera granice radnika. |
| 5. Planirani obroci | PASS | 60 provjera konkurentnih transakcija na zasebnim vezama, uz inventar i kupovinu. |
| 6. Prikaz učitavanja | PASS | Mali zaslon, popunjen i prazan dan, smanjeno kretanje, stabilnost pozicije i ulaz tijekom osvježavanja. |
| 7. Regresija i benchmark | PASS | Kontrola tipova, produkcijski build, 193 backend testa, 221 scenarij u svakom pregledniku, 20 ponavljanja po profilu. |
| 8. Produkcijska aktivacija | PASS | Verificirani poslužiteljski izvori, datoteke sučelja na obje adrese, integritet baze i četiri prolaza u preglednicima. |

Prethodni frontend i poslužiteljski izvori, sigurnosna kopija baze, verificirani paket i puni tragovi dostupni su lokalno u direktoriju izdanja pod `backups/`. Pri povratku na prethodno izdanje vraćaju se prethodna ulazna stranica i tri poslužiteljske datoteke, zatim se ponovno pokrene postojeći zadatak Windowsa i provjere kontrolni sažeci prethodnog izdanja. Baza zadržava sve korisničke upise.

## Produkcijski prolazi kroz module

U svakom prolazu početna je stranica bila Prehrana, a slijed je bio Pregled → Trening → Laboratorij → Prehrana → Pregled. Mjerenje uključuje Playwrightov klik i provjere vidljivosti. Ovi pojedinačni prolazi na stvarnoj instanci imaju zasebnu metodologiju od kontroliranog benchmarka.

| Preglednik | Širina | Pristup | Povratak u Pregled | Novi zahtjevi za dnevni pregled |
|---|---:|---|---:|---:|
| chromium | 390 px | tailscale | 59 ms | 0 |
| chromium | 1440 px | loopback | 58 ms | 0 |
| firefox | 390 px | tailscale | 116 ms | 0 |
| firefox | 1440 px | loopback | 146 ms | 0 |

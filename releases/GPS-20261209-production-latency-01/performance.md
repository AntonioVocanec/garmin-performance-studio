# Produkcijska latencija Pregleda i navigacija

Izdanje `GPS-20261209-production-latency-01` aktivno je na lokalnom poslužitelju i preko Tailscalea. Izvorni commit je `74edbd7d36562bf53871bef52f24baa2a5f18062`. Polazište je `GPS-20261209-module-lifecycle-01`.

## Stvarni ulazak u Pregled

Svaka ćelija prikazuje p50 / p95 / maksimum u milisekundama za 20 ponavljanja. Prvi ulazak počinje klikom iz učitanog dnevnika u novom kontekstu preglednika. Povratak koristi isti datum, a ručno osvježavanje traži nove podatke. Serije na dvjema adresama izmjenjuju redoslijed.

| Preglednik i pristup | Radnja | Prije (ms) | Sada (ms) |
|---|---|---:|---:|
| Chromium, lokalno | Prvi ulazak | 4.341,9 / 4.935,1 / 8.592,7 | 428,1 / 952,4 / 1.476,3 |
| Chromium, lokalno | Povratak | 6,3 / 10,9 / 12,2 | 12,5 / 13,3 / 13,8 |
| Chromium, lokalno | Ručno osvježavanje | 1.351,2 / 3.665,1 / 3.730,6 | 1.281,6 / 1.465,5 / 1.514,8 |
| Chromium, Tailscale | Prvi ulazak | 4.304,5 / 4.667,9 / 4.740,0 | 419,5 / 751,0 / 761,8 |
| Chromium, Tailscale | Povratak | 9,3 / 10,7 / 11,5 | 12,3 / 13,2 / 15,2 |
| Chromium, Tailscale | Ručno osvježavanje | 1.396,7 / 4.053,2 / 4.179,5 | 1.189,0 / 1.915,0 / 2.081,4 |
| Firefox, lokalno | Prvi ulazak | 4.361,7 / 4.617,1 / 4.663,0 | 448,4 / 773,0 / 821,9 |
| Firefox, lokalno | Povratak | 10,0 / 11,4 / 22,7 | 20,4 / 22,3 / 22,5 |
| Firefox, lokalno | Ručno osvježavanje | 3.420,4 / 4.038,5 / 4.296,5 | 1.261,4 / 1.801,5 / 1.840,2 |
| Firefox, Tailscale | Prvi ulazak | 4.311,2 / 4.612,9 / 8.786,4 | 438,8 / 918,0 / 1.173,1 |
| Firefox, Tailscale | Povratak | 10,8 / 18,2 / 20,5 | 16,4 / 22,9 / 23,4 |
| Firefox, Tailscale | Ručno osvježavanje | 3.744,1 / 4.030,6 / 4.222,1 | 1.250,5 / 1.871,6 / 2.040,0 |

### Odakle dolazi vrijeme čekanja

Medijani prvog ulaska mjere se u milisekundama. TTFB obuhvaća obradu na poslužitelju i put do prvog bajta. Vrijeme od parsiranja do dva prikazana okvira uključuje pripremu i zakazivanje prikaza.

| Preglednik i pristup | TTFB prije → sada | Prijenos prije → sada | JSON prije → sada | Od JSON-a do prikaza prije → sada |
|---|---:|---:|---:|---:|
| Chromium, lokalno | 4.283,8 → 410,9 | 0,6 → 0,6 | 0,9 → 0,9 | 70,5 → 65,1 |
| Chromium, Tailscale | 4.246,1 → 400,2 | 0,8 → 0,7 | 0,9 → 0,9 | 73,2 → 65,1 |
| Firefox, lokalno | 4.316,0 → 406,5 | 0,0 → 0,0 | 1,0 → 1,0 | 71,0 → 53,0 |
| Firefox, Tailscale | 4.267,5 → 403,5 | 0,0 → 0,0 | 1,0 → 1,0 | 70,0 → 48,0 |

Povratak je prošao bez zahtjeva prema `/api/dashboard` u svih 80 stvarnih sesija svakog izdanja. U priloženim mjerenjima zasebno su DNS, TCP, TLS, prvi bajt, veličina odgovora, parsiranje, Chromiumovo vrijeme JavaScripta i layouta te Firefoxovo uzorkovano vrijeme JavaScripta i oznake iscrtavanja. Na već otvorenoj vezi faze uspostavljanja veze mogu biti 0 ms. Firefoxov profil koristi ponovljeni fiksni odgovor kako bi mjerenje CPU-a bilo usporedivo.

| Pokrivenost šest osnovnih grupa | Potpuno prije | Potpuno sada | Medijan usporedivih potpunih odgovora prije → sada (ms) |
|---|---:|---:|---:|
| Prvi ulazak | 80 / 80 | 80 / 80 | 4.329 → 433 |
| Ručno osvježavanje | 26 / 80 | 14 / 80 | 3.789 → 1.356 |

Pokrivenost je broj odgovora u kojima svih šest odabranih grupa ima oznaku uspjeha i cijeli traženi raspon. Brži nepotpuni odgovor i potpuni dohvat prikazani su odvojeno u podacima mjerenja.

Pri uzastopnim ručnim osvježavanjima odgovor je sadržavao HTTP 429 za barem jednu od šest osnovnih grupa u 41 od 80 slučajeva prije izmjene i 66 od 80 nakon nje. Ograničenje broja zahtjeva objašnjava sve nepotpune odgovore u završnoj seriji. Vrijeme takvog odgovora mjeri koliko brzo korisnik vidi stanje dostupnosti. Medijan povratka s valjanim cacheom u svim je kombinacijama bio nekoliko milisekundi dulji, uz isti broj zahtjeva prema poslužitelju (0).

## Poslužitelj, podaci i Garmin

| Isti snimljeni izvori i baza | Prije p50 / p95 / maks. (ms) | Sada p50 / p95 / maks. (ms) |
|---|---:|---:|
| Izvori već dostupni | 4.172 / 4.535 / 5.604 | 320 / 339 / 383 |
| Ponavljanje sa snimljenim kašnjenjima | 4.355 / 4.505 / 4.597 | 547 / 556 / 556 |

Najviše vremena trošilo se na ponovnu normalizaciju ključeva za 732 aktivnosti i na spremanje istih dnevnih trendova u velikom broju zasebnih SQLite transakcija. Skup mogućih imena sada se priprema jednom po pretrazi. Normalizirana imena koriste ograničeni cache. Već izračunati dnevni trendovi prosljeđuju se arhivi, a mjerenja i statusi dostupnosti jednog izvora spremaju se u istoj transakciji. Broj otvaranja SQLite veze na fiksnoj snimci pao je s 232 na 8. Normalizirani odgovor, 1.013 vrijednosti i 528 zapisa dostupnosti podudaraju se između izdanja.

U zasebno instrumentiranom procesu sa živim izvorima medijan obrade uz zagrijane izvore bio je 4.265 → 557 ms, a uz prisilno osvježavanje 3.322 → 1.334 ms. Medijan čekanja skupine izvora pri prisilnom osvježavanju bio je 1.308 → 1.113 ms. U tim dvjema serijama (40 poziva po izdanju) glavni skup izvora ni jednom nije dosegao prag od 4.950 ms. U odvojenoj seriji tijekom nedostupnosti dobavljača taj prag dosegnut je u 7 od 20 toplih poziva. Najdulji instrumentirani poziv novog izdanja trajao je 7,00 s, od čega 5,28 s u spremanju zdravstvene arhive. Uzrok tog pojedinačnog zastoja unutar arhive nije izoliran.

Osnovni prikaz prvo traži dnevni sažetak, san, HRV, puls te zadnje dijelove povijesti sna i Body Batteryja. Kada su dostupni, ostalim izvorima preostaje do 600 ms unutar zajedničkog roka od pet sekundi. Ako osnovni izvor zakaže, zadržan je dosadašnji način čekanja većine izvora. Svaki izostali rezultat ima vlastiti status dostupnosti. Isti ograničeni skup radnika i cache poslužuju i naknadne posjete. U pokusu sa šest dostupnih i 24 namjerno zadržana izvora medijan je bio 125 → 31 ms uz skraćene testne rokove. Broj planiranih čitanja i krajnje točke ostali su isti.

Mjerenja odvajaju čekanje reda, trajanje posla, cache hitove i broj opaženih poziva na svakoj transportnoj granici. Jedan zahtjev može prijeći više takvih granica. Pojedinačni HTTP pozivi koje Garmin obavlja unutar MCP usluge nisu vidljivi aplikaciji.

## Odziv sučelja i spora veza

| Kontrolirani uvjet i radnja | Prije p50 / p95 / maks. (ms) | Sada p50 / p95 / maks. (ms) |
|---|---:|---:|
| Računalo, prvi dnevnik | 377 / 407 / 498 | 380 / 401 / 464 |
| Mobilni prikaz, prvi dnevnik | 374 / 392 / 498 | 356 / 371 / 471 |
| Mobilni CPU 4×, prvi dnevnik | 894 / 1.029 / 1.042 | 885 / 1.053 / 1.097 |
| Mobilni CPU 4×, blokiranje glavne niti | 222 / 287 / 303 | 180 / 301 / 319 |
| Mobilni CPU 4×, prvi klik do otvorenog unosa | 229 / 278 / 306 | 235 / 277 / 286 |
| Spora veza, novi datum nakon promjene tabova | 315 / 349 / 358 | 230 / 232 / 232 |
| Spora veza, ponovni odabir datuma | 8 / 10 / 10 | 7 / 8 / 9 |
| Nedostupan Garmin, vrijeme do poruke | 1.351 / 1.362 / 1.371 | 1.354 / 1.362 / 1.362 |
| Nedostupan Garmin, povratak u dnevnik | 11 / 18 / 21 | 10 / 14 / 16 |

Dodatna provjera izmjenjivala je staro i novo sučelje na istom stroju, uz isti sadržaj baze i 20 parova posjeta. Pri CPU-u 4× prvi klik do otvorenog unosa imao je p50 / p95 / maksimum 226 / 256 / 266 → 222 / 231 / 239 ms. Medijan uparenih razlika iznosi -0,9 ms. Prvi uporabivi dnevnik u tom pokusu iznosio je 882 → 859 ms, uz TBT 208 → 162 ms.
Procijenjeni 95-postotni interval za medijan uparene razlike prvog klika iznosi od -10,0 do 1,1 ms i obuhvaća nulu. Mjerenja potvrđuju niži medijan blokiranja glavne niti, dok ubrzanje prvog klika ostaje nepotvrđeno. U odvojeno pokrenutoj seriji p95 i maksimum mobilnog TBT-a porasli su unatoč nižem medijanu.

Pri promjeni na novi datum broj ponavljanja s opaženim preklapanjem ranije započetog prijenosa JavaScripta pao je s 20/20 na 0/20. Do kraja istog slijeda radnji medijan kumulativne veličine prenesenih modula bio je 463 → 219 KiB. Preklapanje se broji za Resource Timing zahtjeve dovršene do trenutka mjerenja. Podaci pojedinih koraka uključuju i broj API poziva, duge zadatke i pomake rasporeda.

ECharts se prvi put učitava kad odjeljak s grafom ostane otvoren nakon kratke navigacije. Zatvoreni izvještaji prate svoj odjeljak i jednokratno se montiraju pri otvaranju. Prvi klik na „Dodaj unos” koristi već pripremljeni obrazac. Odgođeno otvaranje upravo tog obrasca u pokusnoj je verziji usporilo prvi klik pa je ta promjena odbačena. Pri prelasku preko Laboratorija EKG i temperatura kože prethodno su pokretali više konkurentnih prijenosa. Biblioteka za grafikone sada se dohvaća u jednoj datoteci nakon što graf kratko ostane u prikazu. Ova datoteka prelazi Viteov zadani prag za upozorenje o veličini. Preuzima se na zahtjev. Otvorena poveznica na odjeljak ostaje poravnata ispod navigacije i kad sadržaj iznad nje promijeni visinu. Najskuplji preostali poslovi u mobilnom tragu uključuju izračun rasporeda i JavaScript prilikom prvog prikaza. Trag jedne sesije služi za lokalizaciju posla, a tablica koristi 20 ponavljanja.

## Pouzdanost i isporuka

Prošli su typecheck, produkcijski build, 197 backend testova i cijela preglednička regresija (226 u Chromiumu i 226 u Firefoxu). Regresija obuhvaća dnevnik, buduće planirane unose, evidenciju zaliha i četiri glavna modula. U dodatnim ponavljanjima provjereni su utrka pri promjeni datuma i modula, oporavak nakon pada uvoza ili mrežnog zahtjeva, istek cachea, sinkronizacija dviju kartica, uklanjanje slušača i 95 usporednih čitanja uz zadržavanje najviše 72 dovršena zapisa. U Laboratoriju zakašnjeli odgovor više ne prebrisuje poruku o pogrešnom odabiru datoteka. Testovi koji mijenjaju podatke radili su na zasebnim bazama.

Prije aktivacije spremljeni su baza, prethodno sučelje i izmijenjeni izvorni kod. Produkcijski indeks zamijenjen je nakon pripreme svih resursa. Na obje adrese potvrđeni su hashovi svih 56 datoteka te prolaz Chromium i Firefox provjera na širinama 390 i 1440 px. Baza ostaje na verziji 17. Provjere integriteta i stranih ključeva prolaze, a sadržaj svih 30 tablica prehrane podudara se sa sigurnosnom kopijom. Po završetku pregleda poslužiteljski dnevnik nema novih iznimki ni HTTP 5xx.

Mobilne provjere provedene su emulacijom na Windowsu. Tailscale je testiran sa stroja koji poslužuje aplikaciju. Fizički telefon i stvarna mobilna mreža nisu obuhvaćeni. Prisilno osvježavanje ovisi o dostupnosti vanjskog izvora pa je usporedba na istoj zamrznutoj snimci prikazana zasebno.

Raspodjele po scenarijima i preglednicima nalaze se u [benchmark.json](benchmark.json). Trajanja po Garminovu izvoru, red čekanja i broj poziva nalaze se u [source-timings.json](source-timings.json). Provjere izdanja zabilježene su u [verification.json](verification.json) i [local-activation.json](local-activation.json).

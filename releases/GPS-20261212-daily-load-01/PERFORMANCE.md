# Učitavanje Pregleda i Prehrane

**12. prosinca 2026. · GPS-20261212-daily-load-01 · aktivirano i provjereno**

Najveći pomak vidi se pri prvom otvaranju uz sporiji procesor ili mrežu. Na mobilnom profilu s četverostruko usporenim procesorom Pregled je spreman **319 ms ranije**. Na sporoj mreži Pregled je spreman **185 ms ranije**, a dnevnik **135 ms ranije**. U osam pomoćnih prikaza Prehrane uklonjeno je **55 od 73** početna poziva.

Postoji i trošak. Na standardnim profilima medijan prvog otvaranja Pregleda porastao je za 15 do 16 ms dok je p90 pao za 90 do 93 ms. Na sporijem procesoru medijan dnevnika porastao je za 9 ms, a prvi prijelaz iz dnevnika u Pregled za 15 ms. Odluka o aktivaciji uzima u obzir te razlike, kraća spora otvaranja, smanjenje blokiranja preglednika i popravke prikaza pri grešci. Promjene nisu ubrzale svaki pojedini scenarij.

Ova vremena opisuju kontroliranu usporedbu izdanja. U [produkcijskoj dijagnostici](#što-se-čeka-u-produkciji) vidi se da pojedini pozivi vanjskih izvora traju više sekundi. Usporavanje Garmina i dalje može biti dominantno.

## Prvo otvaranje

| Profil | Odredište | Medijan prije → poslije (ms) | Promjena | p90 prije → poslije (ms) | Bržih parova |
|---|---|---:|---:|---:|---:|
| Računalo | Pregled | 234,4 → 249,8 | +6,6 % | 352,6 → 262,8 | 2/10 |
| Računalo | Dnevnik | 163,8 → 158,2 | -3,4 % | 178,4 → 166,4 | 8/10 |
| Računalo | Katalog | 168,2 → 152,8 | -9,1 % | 173,9 → 163,0 | 8/10 |
| Mobitel | Pregled | 234,0 → 250,1 | +6,9 % | 352,9 → 259,8 | 3/10 |
| Mobitel | Dnevnik | 167,2 → 156,5 | -6,4 % | 170,8 → 158,1 | 10/10 |
| Mobitel | Katalog | 172,7 → 145,1 | -16,0 % | 179,0 → 154,7 | 9/10 |
| CPU ×4 | Pregled | 1145,8 → 826,4 | -27,9 % | 1152,8 → 833,6 | 10/10 |
| CPU ×4 | Dnevnik | 734,9 → 743,5 | +1,2 % | 750,1 → 751,8 | 3/10 |
| CPU ×4 | Katalog | 651,7 → 627,2 | -3,8 % | 658,1 → 633,2 | 10/10 |
| Spora mreža | Pregled | 773,8 → 588,4 | -24,0 % | 789,2 → 593,3 | 10/10 |
| Spora mreža | Dnevnik | 852,8 → 718,2 | -15,8 % | 862,8 → 720,9 | 10/10 |
| Spora mreža | Katalog | 943,8 → 737,2 | -21,9 % | 964,4 → 755,7 | 10/10 |

Katalog je u svim profilima brži i traži samo popis namirnica. Dnevnik u oba izdanja traži profil, dnevnik i energiju. Pregled u promatranom intervalu u oba izdanja u medijanu pokreće četiri API zahtjeva, uključujući naknadnu analitiku.

## Nakon klika na drugi tab

U svakom retku polazište je drugi glavni tab. Primjerice, red Dnevnik mjeri prvi prijelaz s Pregleda na Prehranu.

| Profil | Odredište | Medijan prije → poslije (ms) | Promjena | p90 prije → poslije (ms) | Bržih parova |
|---|---|---:|---:|---:|---:|
| Računalo | Dnevnik | 72,0 → 72,1 | +0,1 % | 79,9 → 75,7 | 7/10 |
| Računalo | Pregled | 203,6 → 206,8 | +1,6 % | 219,9 → 210,7 | 7/10 |
| Mobitel | Dnevnik | 69,9 → 72,9 | +4,3 % | 78,0 → 85,1 | 3/10 |
| Mobitel | Pregled | 201,0 → 204,0 | +1,5 % | 212,9 → 209,5 | 4/10 |
| CPU ×4 | Dnevnik | 249,5 → 249,3 | -0,1 % | 256,2 → 251,8 | 5/10 |
| CPU ×4 | Pregled | 399,5 → 414,5 | +3,8 % | 417,4 → 437,0 | 6/10 |
| Spora mreža | Dnevnik | 375,2 → 376,9 | +0,4 % | 381,3 → 379,3 | 5/10 |
| Spora mreža | Pregled | 235,2 → 235,1 | 0,0 % | 238,8 → 237,4 | 6/10 |

## Povratak u prvi tab

| Profil | Odredište | Medijan prije → poslije (ms) | Promjena | p90 prije → poslije (ms) | Bržih parova |
|---|---|---:|---:|---:|---:|
| Računalo | Pregled | 6,1 → 6,2 | +1,6 % | 6,5 → 6,4 | 2/10 |
| Računalo | Dnevnik | 7,5 → 7,5 | +0,7 % | 7,9 → 7,8 | 4/10 |
| Mobitel | Pregled | 6,2 → 6,3 | +3,3 % | 6,4 → 6,8 | 4/10 |
| Mobitel | Dnevnik | 7,3 → 7,3 | -0,7 % | 8,2 → 7,6 | 4/10 |
| CPU ×4 | Pregled | 35,8 → 36,5 | +1,8 % | 37,0 → 37,0 | 3/10 |
| CPU ×4 | Dnevnik | 42,1 → 42,8 | +1,4 % | 44,0 → 44,4 | 4/10 |
| Spora mreža | Pregled | 6,5 → 6,5 | +0,8 % | 6,8 → 6,9 | 4/10 |
| Spora mreža | Dnevnik | 7,3 → 7,5 | +2,1 % | 7,5 → 7,7 | 3/10 |

U ovim brzim povratcima medijan novih API poziva bio je nula u svakom profilu za oba izdanja. Odabrani dan još je bio svjež. Za promjenu datuma, istek svježine i prekinute zahtjeve postoje odvojeni funkcionalni testovi.

## Gdje se troši vrijeme prvog otvaranja

Tablica prikazuje medijane prije i poslije. Stupac Modul označava početak preuzimanja koda Pregleda ili Prehrane. Stupac Podaci označava početak zahtjeva za dnevni pregled, dnevnik ili popis namirnica. Blokiranje je zbroj dijelova pojedinačnih dugih zadataka iznad 50 ms koji su počeli prije spremnosti. FCP obuhvaća prvi vidljiv sadržaj, uključujući poruku o učitavanju. Resursi obuhvaćaju kodirana tijela datoteka iz `/assets/` čiji je prijenos počeo i završio do spremnosti.

| Profil | Odredište | Modul (ms) | Podaci (ms) | Blokiranje (ms) | FCP (ms) | Resursi (kB) |
|---|---|---:|---:|---:|---:|---:|
| Računalo | Pregled | 174,5 → 45,0 | 45,0 → 45,5 | 64,5 → 5,0 | 172,0 → 144,0 | 127,4 → 128,5 |
| Računalo | Dnevnik | 65,5 → 45,0 | 118,5 → 65,5 | 0,0 → 0,0 | 98,0 → 104,0 | 155,5 → 156,9 |
| Računalo | Katalog | 65,5 → 45,0 | 111,0 → 118,0 | 0,0 → 0,0 | 100,0 → 108,0 | 175,9 → 177,3 |
| Mobitel | Pregled | 172,5 → 44,5 | 45,0 → 44,5 | 64,0 → 5,0 | 186,0 → 142,0 | 127,4 → 128,5 |
| Mobitel | Dnevnik | 65,0 → 44,5 | 117,0 → 66,0 | 0,0 → 0,0 | 96,0 → 100,0 | 155,5 → 156,9 |
| Mobitel | Katalog | 64,5 → 45,0 | 113,0 → 115,5 | 0,0 → 0,0 | 96,0 → 102,0 | 175,9 → 177,3 |
| CPU ×4 | Pregled | 858,0 → 246,0 | 793,0 → 250,0 | 585,5 → 314,5 | 704,0 → 232,0 | 127,4 → 128,5 |
| CPU ×4 | Dnevnik | 304,5 → 250,0 | 546,0 → 288,0 | 201,5 → 194,0 | 232,0 → 232,0 | 155,5 → 156,9 |
| CPU ×4 | Katalog | 302,5 → 244,0 | 505,5 → 506,5 | 138,5 → 126,0 | 228,0 → 232,0 | 175,9 → 177,3 |
| Spora mreža | Pregled | 548,5 → 297,0 | 391,5 → 298,0 | 64,0 → 0,0 | 398,0 → 310,0 | 127,4 → 121,7 |
| Spora mreža | Dnevnik | 459,5 → 300,5 | 717,5 → 416,5 | 0,0 → 0,0 | 312,0 → 312,0 | 155,5 → 156,9 |
| Spora mreža | Katalog | 455,0 → 291,5 | 702,5 → 619,5 | 0,0 → 0,0 | 308,0 → 302,0 | 157,0 → 158,4 |

- Na usporenom procesoru kod Pregleda kreće oko 612 ms ranije, a podaci oko 543 ms ranije. Blokiranje pada s 586 na 315 ms. Na standardnim profilima početak dohvaćanja podataka ostaje oko 45 ms iako se modul pokreće ranije.
- Na sporoj mreži čitanje dnevnika počinje 301 ms ranije. Dio tog vremena preklapa se s učitavanjem ostatka sučelja. Na usporenom procesoru zahtjev kreće 258 ms ranije, ali korisnik i dalje čeka da se nacrtaju kontrole.
- Na računalu se do spremnosti prenosi oko 1,1 kB više za Pregled i 1,4 kB više za dnevnik. Poboljšanja dolaze ponajprije od redoslijeda rada i manjeg broja zahtjeva.
- Medijan pomaka rasporeda do prvog prikaza bio je nula. Pri programskom prelasku s Pregleda na dnevnik na mobilnoj širini u obje verzije ostaje pomak oko 0,096. Mjerena je suma pomaka bez nedavnog korisničkog unosa samo za taj kratki interval. Rezultat se ne može izravno preslikati na stvarni dodir ili cjelokupni CLS stranice.

## Opterećenje pomoćnih prikaza Prehrane

Svaki je prikaz otvoren zasebno. Zbroj od 73 prije i 18 poslije znači 75,3 % manje zahtjeva **kroz tih osam otvaranja**. Za uobičajen pojedinačni ulazak u dnevnik vrijedi zasebno mjerenje iz prve tablice.

| Prikaz | Prije | Poslije | Preostale rute iza `/api/nutrition/` |
|---|---:|---:|---|
| Zalihe | 10 | 3 | `foods`, `inventory`, `supplements/catalogue` |
| Kupnja | 9 | 2 | `foods`, `shopping/lists` |
| Katalog | 9 | 1 | `foods` |
| Povijest zaliha | 9 | 1 | `inventory/history` |
| Recepti | 9 | 4 | `foods`, `inventory`, `profile`, `recipes` |
| AI recepti | 9 | 1 | `profile` |
| Priprema | 9 | 4 | `foods`, `prep/schedule`, `profile`, `recipes` |
| Porcije | 9 | 2 | `inventory?asOf=…`, `profile` |

Za ove prikaze uklonjena je ovisnost o `/api/nutrition/dashboard` i `/api/nutrition/diary`. Time npr. neuspjeh dnevnog cilja više ne može srušiti zajedničko čekanje Kataloga na devet odgovora. Naknadne korisničke radnje mogu pokrenuti dodatne zahtjeve.

## Što je bilo aktivno

Na početku provjere Git je sadržavao 261 dostupnu reviziju. Na grani `master` bilo ih je 256. Ostalih pet s grane `codex/nutrition-trends-layout` ima ekvivalentne zakrpe na glavnoj grani. Pregled je obuhvatio povijest promjena, 100 verzioniranih manifesta i 39 zapisa `ACTIVATION.md` do `dfc62aa`. Detaljna provjera koda odnosila se na putanje učitavanja Pregleda i Prehrane te zajedničke izvore i testove.

| Prethodna isporuka | Izvor | Zapis | Što je važno za ovaj pregled |
|---|---|---|---|
| [Vlakna](../GPS-20261212-fiber-01/ACTIVATION.md) | `8117fcd` | `2c2f000` | Očuvanje poznatih vlakana iz spremljenih sastojaka |
| [Makronutrijenti](../GPS-20261212-diary-macros-01/ACTIVATION.md) | `f10c549` | `2683c3a` | Sažeti prikaz uz zadržavanje preciznosti |
| [Dodaci i zalihe](../GPS-20261212-supplement-gallery-01/ACTIVATION.md) | `9f33250` | `15ef00b` | Grupiranje zaliha i prikaz fotografija |
| [Dnevni pregled](../GPS-20261212-overview-01/ACTIVATION.md) | `4328f92` | `dfc62aa` | Dnevni signali, Runna i ocjene treninga |

Za ranije učitavanje dnevnih signala i ograničavanje čekanja ključni su `a8b9600` i `d36fcc7`. Promjena datuma i spremnost pojedinih prikaza razvijale su se kroz `702eda4`, `dd59e82` i `74edbd7`. Dijeljenje čitanja i spremanje rezultata nadograđeni su u `ccd0289` i `4469329`. Odgođeno pokretanje analitike Pregleda potječe iz `e857b02`, a odvajanje dnevnika od čekanja na energiju iz `8241846`. Te su optimizacije već uključene u polaznu verziju.

**Razlika Gita i poslužitelja.** Na disku se devet praćenih datoteka i jedna nepraćena komponenta podudaralo s kontrolnim zbrojevima lokalnih izmjena iz prethodnog manifesta. Iz takvog je stanja reproducirano svih 111 datoteka prethodnog izdanja i potvrđen njihov sadržaj na obje adrese. A/B usporedba koristi to izdanje. Čisti `dfc62aa` nije sadržavao potpunu implementaciju koju su pozivi na poslužitelju već trebali. Na izdvojenoj kopiji jedan od pet testova za `GarminReadPool` završio je s `TypeError` za argument `jobs` u `retain`. Nedostajale su i metode za detalje, odgođena čitanja i završetak rada. Produkcijski proces već je imao odgovarajuću lokalnu zakrpu. Rizik se odnosio na novu instalaciju iz Gita.

U revizijama `27e6bf0` i `8c01ff6` usklađene su praćene izmjene, uključujući testove nastavaka čitanja, dnevnika i trendova. Nepovezana lokalna komponenta i privatni zapisi ostali su izvan predaje. Izdvojena kopija bez lokalnih dodataka proizvela je svih 112 datoteka kandidata s identičnim SHA-256 vrijednostima.

## Što se čeka u produkciji

Postojeća zbirna dijagnostika prije aktivacije, 12. prosinca 2026. oko 09:22 po zagrebačkom vremenu, razlikuje rad poslužitelja od prikaza u pregledniku. Unutar prethodna 24 sata zabilježena je 831 minuta aktivnosti. Ukupno je bilo 1 415 API poziva za cijelu aplikaciju, od toga 252 spora po pragu od jedne sekunde i tri pogreške. Iz tog zbroja nije moguće utvrditi pripadaju li pogreške ovim tabovima. Histogram smješta medijan do 100 ms i p95 do 10 s. Maksimum je bio 45,9 s.

- Od 139 provjera odgovora Pregleda, 123 su imale svih šest glavnih izvora spremno (88,5 %), a 16 barem jedan nepotpun izvor. Uvjet u [app.py](../../app.py) obuhvaća dnevni sažetak, san, HRV, puls, povijest sna i Body Battery. Jedno otvaranje može imati više odgovora.
- Za 1 590 dohvata izvora gornja granica razreda medijana bila je 500 ms, a razreda p95 pet sekundi. Maksimum je bio 30 s. Zabilježeno je 355 događaja korištenja starijih podataka kao zamjene.
- Za 143 spremanja zdravstvenih podataka u arhivu p95 bio je u razredu do 50 ms, maksimum 53,57 ms, a najdulje čekanje na zaključavanje za pisanje 0,52 ms. Prioritet za daljnje mjerenje su udaljeni izvori. Ovi podaci sami ne objašnjavaju svaki spori poziv.

Kraći uzorak procesa nakon 1 503 sekunde rada daje sljedeća trajanja. Svaki red obuhvaća sve zahtjeve te rute uključujući nastavke. Paralelne rute se preklapaju pa zbrajanje vremena ne daje vrijeme do prikaza.

| Ruta | Broj | Prosjek u ms | Najdulje u ms |
|---|---:|---:|---:|
| `/api/dashboard` | 7 | 3 101,06 | 14 055,62 |
| `/api/skin-temperature` | 4 | 4 136,97 | 13 688,52 |
| `/api/weather/forecast` | 5 | 41,83 | 203,16 |
| `/api/analytics/training-decision` | 7 | 23,11 | 29,97 |
| `/api/nutrition/diary` | 4 | 449,80 | 1 178,22 |
| `/api/nutrition/profile` | 4 | 107,27 | 162,91 |
| `/api/nutrition/energy` | 3 | 726,51 | 947,65 |
| `/api/nutrition/dashboard` | 3 | 781,01 | 1 942,41 |
| `/api/nutrition/foods` | 3 | 71,57 | 81,85 |
| `/api/nutrition/recipes` | 3 | 130,92 | 157,59 |
| `/api/nutrition/inventory` | 3 | 140,01 | 167,60 |

## Kako se otvaraju tabovi

### Pregled

1. [Početni HTML](../../frontend/index.html) određuje dan i odredište. Prije izbora aktivnog taba preglednik je izračunavao raspored cijelog skrivenog sadržaja. Sada s tim čeka da navigacija sakrije neaktivne panele. Pokazatelj učitavanja pojavljuje se nakon 150 ms, detaljnija poruka nakon tri sekunde, a mogućnost oporavka nakon 45 s ako nema završnog događaja.
2. [Pokretanje aplikacije](../../frontend/src/startup.ts) šalje zahtjev za odabrani dan te paralelno učitava navigaciju i kod Pregleda. [Poslužitelj](../../server.py) daje prednost sedam čitanja za prvi prikaz. Za glavno prikupljanje predviđeno je pet sekundi, za detalje do 350 ms unutar preostalog vremena. Ako je potreban nastavak, njegov rok za prikupljanje je 18 s. To su rokovi dijelova obrade. Ukupno HTTP vrijeme uključuje i druge korake.
3. Temperatura kože i vrijeme dohvaćaju se odvojeno. Dodatna se analitika pokreće nakon prvog prikaza. [Klijent](../../frontend/src/lib/api.ts) dijeli čitanja istog dana, s rokom svježine do 60 s za prihvatljive rezultate odnosno 5 s kod statusa izvora 429 ili 5xx.

### Prehrana

1. Izravan ulazak u dnevnik zaobilazi zahtjev za Pregled. Učitavanje [modula Prehrane](../../frontend/src/nutrition/NutritionShell.svelte) preklapa se s pokretanjem aplikacije. Za uobičajene poveznice profil i dnevnik kreću prije nego što je prikaz montiran. Komponenta preuzima ista dva zahtjeva, zajedno s eventualnom pogreškom. Promjena datuma ili izmjena u drugoj kartici poništava zastarjele rezultate.
2. [Klijent prehrane](../../frontend/src/lib/nutritionApi.ts) dijeli profil do 300 s i dnevnik istog datuma do 60 s. Izostanak automatskog Garminova cilja sprječava spremanje nepotpunog dnevnika kao svježeg. Sam dohvat dnevnika može kratko čekati određivanje cilja.
3. [Energija](../../nutrition/garmin_adapter.py) ide zasebno. Dnevno čitanje ima početni rok prikupljanja 0,9 s i nastavak do 18 s. Korisnik može otvoriti unos ručka dok se energija još dohvaća. Posebni prikazi zaliha i kuhinje više ne ovise o dnevniku ni o izračunu dnevnog cilja.

## Ispravljene greške i zaštitni testovi

| Situacija | Novo ponašanje | Provjera |
|---|---|---|
| Ručno osvježavanje propadne dok je prethodni dan još svjež u memoriji | Ponovni pokušaj zaista šalje zahtjev. Upozorenje označava posljednje poznate podatke. | [Ponovni pokušaj](../../tests/e2e/overview-retry.spec.ts) |
| Prelazak s uspješnog dana na nedostupan pa povratak | Ponovno se iscrtava cijeli prethodni dan, uključujući polja u koja je greška upisala poruku. | [Povratak](../../tests/e2e/overview-retry.spec.ts) |
| Promjena taba usred osvježavanja | Novije vrijednosti ostaju vidljive. Prekinuti dohvat nastavlja se samo za odgovarajući datum. | [Nastavak](../../tests/e2e/dashboard-resume.spec.ts) |
| Stara ili kodirana poveznica na Prehranu | Pokretanje i navigacija usklađuju odredište pa prestaje čekanje na događaj pogrešnog taba. | [Poveznice](../../tests/e2e/overview-retry.spec.ts) |
| Rani odgovor, pogreška ili promjena podataka tijekom pokretanja | Zadržava se jedan odgovarajući zahtjev i odbacuje rezultat iz starog konteksta. | [Dnevnik](../../tests/e2e/diary-startup.spec.ts) i [dijeljenje](../../tests/e2e/shared-requests.spec.ts) |
| Zalihe i porcije ovise o datumu | Upozorenja zbrajaju tisućinke, porcije odvajaju sadašnje fizičko stanje od raspoloživosti na odabrani dan, a nula se razlikuje od podatka koji nedostaje. | [Resursi](../../tests/e2e/nutrition-resources.spec.ts) |

## Sljedeće optimizacije po prioritetu

1. **Odvojiti mjerenje prvog odgovora od nastavka u postojećoj dijagnostici.** Zasebno grupirati uobičajeno otvaranje, ručno osvježavanje i nastavak. Bilježiti samo zbirne raspone trajanja i potpunost šest izvora, bez datuma odabranog dana, identifikatora ili sadržaja. Usporediti p50 i p95 na dovoljno velikom uzorku prije odluke o rokovima čekanja. Kraći rok može povećati broj nepotpunih dana.
2. **Profilirati prvi prikaz dnevnika na slabijem procesoru.** Usporediti vrijeme do gumba za ručak uz odgođeno pokretanje trenutno zatvorenih dijaloga i rezerviran prostor za zaglavlje dnevnika. Zadržati odabrani datum i pristup tipkovnicom. Provjeriti stvaran dodir, usporenu mrežu i PWA na fizičkom telefonu.
3. **Izdvojiti dohvat povijesti energije za Trendove ako mjerenje potvrdi korist.** Nednevna grana adaptera može pozvati cijeli `build_dashboard`. Usporediti uži dohvat na sintetičkoj povijesti s prekidima, nedostajućim danima i privremenim rezultatima. Prije zamjene tražiti jednakost datuma i statusa te manje čekanja bez povećanja broja poziva. Dnevni prikaz već ima užu putanju.
4. **Odvojeno provjeriti paket grafikona.** Vite upozorava na ECharts od 616,67 kB nakon minifikacije (207,26 kB gzip). Učitava se na zahtjev. Prvo izmjeriti otvaranje samih grafikona pa odlučiti isplati li se dodatna podjela.

## Metoda i granice mjerenja

Mjerena je prethodna aktivna verzija nasuprot kandidatu `e322e34`. [Scenarij](../../tests/performance/dual-load.spec.ts) i [konfiguracija](../../playwright.compare.config.ts) koriste dva lokalna poslužitelja istog koda sa zasebnim sintetičkim SQLite bazama. Za svaki profil i svaki početni prikaz izostavljen je jedan par za zagrijavanje. Slijedi deset parova s izmjenom redoslijeda verzija. U 4 profila × 2 verzije × 10 ponavljanja × 7 koraka nastaje 560 opažanja. Koraci unutar jednog otvaranja međusobno su povezani.

- Chromium za svako početno otvaranje koristi novi kontekst bez servisnog radnika. Računalo ima 1 440 × 900, mobilni prikaz 390 × 844. Profil CPU ×4 dodaje četverostruko usporavanje procesora mobilnom prikazu. Profil spore mreže zasebno dodaje 80 ms latencije, 750 kB/s preuzimanja i 250 kB/s slanja. To su simulacije na računalu.
- Vanjski odgovori su kontrolirani. Zahtjevu za Pregled dodano je 160 ms, a energiji 250 ms. Lokalni API prehrane radi na probnim podacima. Mrežno ograničenje preglednika ne predstavlja stvarni put do Garmina. Raspodjela zapisa stvarne baze, dugotrajna PWA sesija i stvarni telefon ostaju izvan mjerenja.
- Početak je navigacija ili slanje događaja klika. Kraj je prva provjera u okviru iscrtavanja kad nestane početni zaslon i vidi se spreman dnevni pokazatelj Pregleda, aktivan gumb za dodavanje ručka u spremnom dnevniku ili prvi otvorivi sažetak Kataloga. Dodatni grafikoni i energija mogu stići kasnije.
- Za svaki red izračunati su medijan i deveta vrijednost u poretku deset mjerenja (p90). Promjena uspoređuje medijane. Negativan postotak znači kraće čekanje. Zadnji stupac broji parove u kojima je kandidat bio brži. Male razlike od nekoliko milisekundi, osobito pri povratku, osjetljive su na trenutak provjere i raspoređivanje rada u pregledniku.
- Broj API poziva prati se još 320 ms nakon otvaranja Pregleda i dnevnika te 55 ms u ostalim koracima. To dodatno vrijeme izuzeto je iz trajanja. Uzorci s ranijeg probnog pokretanja prekinutog zbog `ERR_NO_BUFFER_SPACE` izostavljeni su u cijelosti. Završna usporedba radi serijski.

[Upute za ponavljanje](../../tests/performance/README.md) · [Pojedinačna mjerenja](measurements.csv) · [Sažetak svih kombinacija](summary.csv) · [Pozivi pomoćnih prikaza](requests.json) · [Zapis aktivacije](ACTIVATION.md)

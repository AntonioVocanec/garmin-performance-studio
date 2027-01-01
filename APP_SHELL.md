# App Shell i navigacija

## Kad se dan ne učita

„Pokušaj ponovno” provjerava dostupnost poslužitelja i pristup susjednom pokretaču. Nakon povratka veze otvara isti prikaz. Kôdovi 502, 503 i 504 za dokument otvaraju spremljenu javnu stranicu za oporavak kad je dostupna. Odbijen pristup ostaje odbijen. Ni API ni pokretač ne spremaju se u javnu predmemoriju.

„Otvori dan bez veze” prikazuje zadnji raspoloživi sažetak dana za čitanje s datumom i vremenom spremanja. Pod Pregled → Prilagodi → Prikaz spremanje se uključuje izričito po pregledniku. Spremaju se koraci, aktivne kalorije, osnovni plan i aktivnosti bez GPS-a i bilješki. Čuva se jedan sažetak do 14 dana u postojećem lokalnom spremištu. Korisnik ga može obrisati i bez mreže. Svatko tko ima pristup tom otključanom profilu preglednika može pročitati sažetak. Ne uključuj ga na dijeljenom uređaju.

Ako Studio nije pokrenut, pristup na uparenom uređaju i postupak za vrijeme radova opisani su u [održavanju](MAINTENANCE.md).

## Ikona Studija

Izvornik je `public/icons/garmin-studio.svg`. Nakon izmjene pokreni `pnpm icons:pwa` za veličine 180, 192, 512 i izrezivu inačicu 512. Uskladi verzije izvornika u HTML-u, manifestu i oba service workera. Za ovu inačicu vrijedi `?v=6`. Provjeri prikaz u kartici, puni i kružni izrez, postojeću instalaciju, novu instalaciju i ponovno otvaranje izvan mreže. Operacijski sustav upravlja trenutkom osvježavanja prečaca.

## Dnevnik prehrane na prijelazu dana

Za unaprijed planirane recepte na budućem datumu prikazuju se porcije. Na njihov datum prema vremenu u Zagrebu Studio ih u otvorenom dnevniku evidentira kao pojedene. Postupak se pokreće pri pokretanju Studija i na prijelazu dana, čak i kad je preglednik zatvoren. Ako je računalo bilo ugašeno više dana, obrađuje samo tekući dan. Naknadno dodani ili premješteni planovi za danas ostaju za ručnu odluku. Automatski postupak ne zaključava dnevnik i ne potvrđuje dodatke prehrani.

Svaki obrok koristi postojeću transakciju s provjerom verzije. Evidentira se puna planirana količina. Iz zaliha se skida raspoloživa količina. Za pripremljeni obrok skidaju se samo gotove porcije. Oznaka „Automatski iz plana” razlikuje te unose u dnevniku. Za sve unose hrane vrijedi postavka „Zanemari upozorenje o preniskim zalihama”. Kada je uključena, izostaju upozorenje, najava čitaču zaslona i zahtjev za dodatnu potvrdu. Kada je isključena, redak označava manjak, detalji prikazuju količine, a ručni unos može se spremiti unatoč manjku. Automatski obrok sprema se u oba slučaja. Ispravak i poništavanje koriste stvarne promjene zaliha. Ponovno pokretanje ne vraća poništeni obrok. Kod novih izravnih unosa namirnice za budući datum Studio čuva namjeru skidanja zaliha i izvorni nutritivni zapis.

Otvoreni dnevnik osvježava se na promjenu dana. Ako je čitanje prethodilo upisu, kratko ponovi čitanje samo za odabrani dan s neriješenim planom. Nakon promjene datuma gumbi „Dodaj unos” i „Detalji unosa” ostaju na mjestu od pritiska do otpuštanja i u WebKitu. Povratak u postavke upozorenja koristi trenutačni položaj gumba.

## Teme i osvježavanje u Studiju P2

`studioPalette.css` sadrži obje palete i lokalni DM Sans. `studioDesign.css` uređuje zajednički raspored, navigaciju i fokus. Pri promjeni teme grafovi mijenjaju boje uz očuvanje korisnikova odabira. Podloga karte ima vlastiti izbor. Na manjim zaslonima upravljanje ostaje dostupno tipkovnicom i dodirom.

U produkcijskom HTML-u `#gps-production-version` već postoji pri učitavanju. U `dashboardViews.ts` paneli se umeću ispred oznake kako bi ona ostala ispod svih prikaza. Bez oznake paneli se dodaju na kraj istog elementa. Provjera u `studio-theme.spec.ts` obuhvaća položaj i font u obje teme. U Detaljima aktivnosti pritisak ili fokus na popisu i poveznici zaustavlja naknadno vraćanje na početak. Nakon Taba Studio otkriva odabrani red ako ga preglednik ostavi izvan vidljivog prostora. `run-conditions.spec.ts` provjerava odabir tijekom osvježavanja.

Kad je otvorena aktivnost, postojeći odgovor o napretku može sadržavati brojčanu oznaku `activeCycle.activityRevision` u obliku teksta. Nakon promjene oznake `toolFreshness.ts` provjerava lokalnu reviziju aktivnog prikaza. Ponovljena oznaka ne izaziva novo učitavanje. Za ostale prikaze vrijedi uobičajena provjera završetka ciklusa.

`RefreshIndicator.svelte` javlja završetak ciklusa modulu `toolFreshness.ts`. Aktivni prikaz provjerava zaglavlje `X-Studio-Revision` na lokalnom odgovoru. Ako provjera već traje, slijedi jedna dodatna provjera kako prethodni odgovor ne bi prikrio noviju objavu. Otvoreni profil čuva nedovršeni unos, a usporedbe zadržavaju odabir.

U `studio_analytics/mcp_tool_freshness.py` dodatni izvori u `REVISION_ONLY` sudjeluju samo u izračunu oznake promjene. Time se ne mijenjaju redoslijed, ograničenja ni broj zahtjeva prema Garminu. Provjere su u `tests/test_mcp_refresh_priority.py` i `tests/e2e/mcp-studio-refresh.spec.ts`.

## Predmemorija javnih resursa

Vite u HTML dodaje oznake sadržaja statičkih datoteka, uključujući module koji se učitavaju na zahtjev. Nakon uspješnog spremanja početne stranice service worker zadržava resurse trenutačne i neposredno prethodne izgradnje. Dok je otvorena druga kartica, uklanjanje starih datoteka čeka sljedeće uspješno otvaranje bez drugih kartica. Za prvo čišćenje potrebne su dvije različite izgradnje s novim oznakama. Povrat na starije izdanje bez tih oznaka odgađa čišćenje. Uklanjaju se samo prepoznatljive verzionirane datoteke iz mape assets u predmemoriji aplikacije. Izvanmrežni red za slanje i lokalne skice ostaju sačuvani.

## Trening & Load — zaštita Analize trčanja

**Drugi razgovori smiju samo premjestiti cijelu Analizu trčanja i njezinu stavku u navigaciji.** Razvoj je pauziran. Izmjene koda, unutarnjeg izgleda i ponašanja alata dopuštene su isključivo u izvornom razgovoru za Analizu trčanja, označenom u lokalnom `AGENTS.md`. Ako ne možeš potvrditi da radiš u tom razgovoru, vrijedi samo dopuštenje za premještanje.

- Premjesti sekciju zajedno s pripadajućim komentarom. Sačuvaj `#run-analysis`, `#run-analysis-panel` i `#run-analysis-root`. Pravilo vrijedi i na novoj lokaciji.
- Pri redizajnu drugih dijelova aplikacije očuvaj tekstove, kontrole, učitavanje, izračune, zaključke, praćenje, API, podatke i testove ponašanja Analize trčanja. To vrijedi i za posredne izmjene kroz zajedničke stilove i servise.
- Nakon premještanja provjeri otvaranje iz navigacije, izravnom poveznicom i iz detalja aktivnosti. Provjeri da odabir datuma, odabir aktivnosti i povratak u analizu rade kao prije. Ako premještanje zahtijeva promjenu unutar alata, ostavi alat na postojećem mjestu i prijavi što je potrebno izmijeniti.

## Zadani prikaz V1.1

Za Pregled se koristi osam prilagodljivih kartica, uključujući `day-movement` s procjenom gubitka znojem. Na uskim zaslonima naziv aplikacije se sažima. Datum, osvježavanje i dnevni prečaci ostaju dostupni. Ranije adrese vode na aktualne kartice ili vrh Pregleda. Stari moduli ostaju isključeni.

## Povijest koncepata

Koncepti Pregleda provjereni su na polazištu `2ace9ac` s postojećom Analizom trčanja. Postupak pregleda koristi izolirani servis, privremene SQLite baze i sintetičke odgovore.

### Tri povijesna prikaza odabranog dana

| Adresa | Redoslijed i namjena |
|---|---|
| `/?pregled=dan` | **A · Moj dan** otvara Garminov uvid i četiri signala. Ispod njih slijede Runna, prognoza, plan i izvedba, ciljevi te kretanje energije. |
| `/?pregled=tijek` | **B · Tijek dana** prikazuje noć i ostvarene aktivnosti po vremenu, uz odvojen nadolazeći plan. Na širokom zaslonu desno je interaktivni graf Body Batteryja. |
| `/?pregled=trening` | **C · Trening** otvara izvorne upute i prognozu za termin treninga, uz ostvareno trčanje i Garminovo opterećenje. |

Od izdanja GPS-20261213-overview-v11-03 sve navedene adrese i `/?pregled=klasicni` otvaraju [Pregled V1.1](PREGLED_V1.md). Opis koncepata odnosi se na razdoblje prije isključenja.

Sve varijante dijele podatke za isti datum. Model `overviewHealth` odvaja izostanak mjerenja, zabilježenu nulu, djelomičan i stariji zapis. Podaci za san, stres, disanje, SpO₂, hidrataciju, katove, puls, energiju i VO₂ max stižu iz postojećeg odgovora za dan. Temperatura kože i dnevni upitnik koriste postojeća zasebna čitanja. Polje `normalized.overviewZones` dodaje vrijeme po zoni i broj trčanja s podatkom, za dan i sedam dana. Računa se prije nego postojeći zbirni prikaz pretvori izostale vrijednosti u nulu.

`overviewTraining` odvaja aktualni raspored od arhiviranog plana i ostvarenih aktivnosti. Ako postoji termin, prognoza za Bjelovar uzima pripadajući sat. Za buduće dane prikazuju se plan i dostupna prognoza. Izvedba, uvjeti na ruti, prehrana i oporavak za konkretno trčanje otvaraju se kroz postojeći mehanizam `analyseRun` i sidro `run-analysis`. Prijenos uključuje ID, vrstu i datum odabranog trčanja. Drugi sportovi vode samo na svoje detalje.

Stare adrese s prefiksom `lab-recovery-` otvaraju detalje Pregleda i čuvaju postojeće oznake stranica. Laboratorij sadrži nalaze i EKG pretrage. Arhiva nalaza dohvaća se tek nakon otvaranja Laboratorija.

## Karta alata i dubokih poveznica

ID u zadnjem stupcu može se dodati adresi iza znaka `#`. Poveznice na cijeli modul koriste `view-overview`, `view-performance`, `view-nutrition` i `view-lab`. Parametri prije znaka `#` pripadaju postojećoj adresi.

| Skupina | Alati, uključujući proširive prikaze | Sidra i lokalne putanje |
|---|---|---|
| Pregled · Danas | Sažetak, dnevnik, mjerenja i svježina | `overview-today`, `day-summary` |
| Pregled · Trening i raspored | Runna, kalendar i detalji treninga | `day-runna`, `day-week` |
| Pregled · Tijek i ciljevi | Dnevni graf, koraci, procjena znojenja, intenzitet i energija | `day-flow`, `day-movement` |
| Pregled · Mjerenja, vrijeme i opterećenje | San, oporavak, kretanje, zone, prognoza i trenažno opterećenje | `day-measurements`, `day-weather`, `day-load` |
| Trening & Load · Plan | Plan i izvedba, proteklih 30 i sljedećih 14 dana, Runna arhiva i tjedni plan, kalendar trčanja, ritam, monotonija i strain | `performance-plan`, `plan-and-execution`, `training-patterns` |
| Trening & Load · Aktivnosti | Popis i odabir treninga, detalji, oprema aktivnosti, RPE i bilješke, pokrivenost, grafovi, izvedeni krugovi i koraci, tempo i puls, cijeli trening, ručni raspon i prijedlog ujednačenog tempa | `activity-details`, `gear-activity-disclosure`. Za vrijeme, vjetar i usporedbu dijelova iste aktivnosti otvori Analizu trčanja |
| Trening & Load · Running Economy | Procjene iz Garminova profila, usporedba zapisa i zaseban primjer za sedam razreda. [Opis i izvanmrežna proba](RUNNING_ECONOMY.md) | `running-economy`, `running-economy-panel`, `running-economy-root` |
| Trening & Load · Spremnost | **[Training Readiness je zaštićen](TRAINING_READINESS.md)**. Drugi razgovori smiju samo premjestiti cijeli alat i njegovu stavku u navigaciji. Samo izvorni razgovor smije mijenjati kod, izgled i ponašanje alata. | `training-readiness`, `training-readiness-panel`, `training-readiness-root` |
| Trening & Load · Opterećenje | Training Status, akutno i kronično opterećenje, Running Tolerance, tjedna udaljenost prema sportu, vrijeme u HR zonama, Load Focus, Endurance Score, poveznica na VO₂ Max, tjedni zbrojevi i prečac na sljedeći termin u Planu | `training-load` |
| Trening & Load · Analiza trčanja | Tumačenje odstupanja, vremenski uvjeti i unos tijekom trčanja. Automatski odabran par otvara se u Usporedbama | `run-analysis` |
| Trening & Load · Moja izvedba | Procjena izvedbe, usporedivi uvjeti i upravljanje arhivom. Uređivanje unosa vodi na odabrano trčanje u Analizi | `my-performance` |
| Trening & Load · Usporedbe | Splitovi, kilometri i kontekst para A − B, ručni odabir 2–5 trčanja, automatske usporedbe 7/28 dana, uključivanje trake, povijest 84 dana, promjene izvedbe i dinamike te povratak iz referentne aktivnosti | `running-comparison`. Jedna instanca komponente montira se pri prvom otvaranju |
| Trening & Load · Pulse Ox | **Zaštićeno.** Pri redizajnu smije se samo premjestiti cijeli alat i njegova stavka u navigaciji. [Pravila zaštite i opis alata](PULSE_OX.md) | `pulse-ox-acclimation`, `pulse-ox-panel`, `pulse-ox-root` |
| Trening & Load · Trendovi | Tjedni osvrt, odgovor na trening, Trendovi i forma, treninzi kroz vrijeme, Race Predictor, dob kondicije i osobni rekordi | `training-trends`, `weekly-review`, `weekly-plan-disclosure`, `performance-trends`, `performance-trends-disclosure`, `garmin-performance-profile`, `history-window-control` |
| Trening & Load · Oprema | Aktivna i povučena oprema, kilometraža, istrošenost i evidentirani pragovi | `gear-overview` |
| Laboratorij · Nalazi | Unos i uvoz, pregled prije spremanja, arhiva, usporedba i objašnjenja laboratorijskih nalaza | `blood-labs` |
| Laboratorij · ECG pretrage | Garminova ECG očitanja, odabir zapisa i prikaz signala | `ecg-exams` |
| Prehrana · Moj dan | Energija, makronutrijenti, vitamini i minerali, dnevnik, unos obroka, fotografije, potvrda potpunosti, trendovi i zajednička analiza prehrane, oporavka i izvedbe | `nutrition-overview`, `nutrition-diary`, `nutrition-trends` |
| Prehrana · Potrošnja | Dnevna potrošnja, Garminovi energetski podaci, lokalni trendovi i kontekst ciljeva | `nutrition-consumption`, `nutrition-planner` |
| Prehrana · Kuhinja | Recepti, uređivanje i odabir ikone, priprema, porcije, kuhanje i [AI recepti](AI_RECEPTI.md) | `nutrition-recipes`, `nutrition-prep`, `nutrition-portions`, `nutrition-ai-recipes` |
| Prehrana · Zalihe | Stanje, kupovina, katalog i povijest kretanja zaliha | `nutrition-inventory`, `nutrition-shopping`, `nutrition-catalog`, `nutrition-inventory-history` |

### Povijest rekorda u trčanju

U Trendovima, pod `#garmin-performance-profile`, kartica prihvaćenog rekorda ili izbor druge dionice otvara lokalnu povijest. Tek odabir pokreće `GET /api/analytics/run-records?typeId=3&end=YYYY-MM-DD`. Redom 1–7 označavaju 1 km, milju, 5 km, 10 km, polumaraton, maraton i najdulje trčanje. `rows[].value` je proteklo vrijeme u sekundama, a za najdulje trčanje udaljenost u metrima. Granica je uključivi odabrani datum. Poredak uključuje jedan rezultat po aktivnosti. Izvor `garmin` ima prednost nad procjenama `fit` i `km` iz istog trčanja. Izvor `distance` označava ukupnu zabilježenu udaljenost.

Graf prikazuje najbolji rezultat po danu. Odabir točke vodi do retka bez promjene datuma aplikacije. Kad se podudaraju ID, datum i podržana vrsta trčanja, poveznica `Usporedi` nakon odabira predaje aktivnost kao A postojećem prikazu `#running-comparison`. Popis za B završava na datumu A. Povratak vodi na otvorenu povijest. Nepovezani rezultat ostaje vidljiv uz `type: null`.

## Vlasništvo nad prikazom

Prečaci Pregleda su Pregled, Trening, Tjedan, Tijek i Ciljevi. Više otvara dostupne kartice i postavke V1. Stari paneli ostaju izvan aktivnog sučelja. Laboratorij zadržava nalaze i EKG.

`dashboardViews.ts` zadržava module, hash, podsekcije, tipkovničke naredbe i pozicije po modulu. Postojeće čvorove grupira u redoslijedu sekundarne navigacije. `main.shell.dataset.activeView` i dalje objavljuje aktivni modul. `main.ts` montira Svelte komponente na postojeća odredišta u skladu s njihovom vidljivošću. Događaji promjene izvora i navigacije i dalje se objavljuju na prozoru.

Glavni scroll element je `#app-content`. Navigacija zauzima drugi red mreže. Donji sigurni odmak dio je pozadine navigacije. Modalni dijalozi zaključavaju pomicanje sadržaja dok vlastiti popisi ostaju dostupni. ResizeObserver kontrolira rubne indikatore sekundarnog reda, kasnije poravnanje izravno odabrane sekcije i postojeće dimenzije grafikona. Namjera korisničkog pomicanja zaustavlja praćenje sidra pri kasnijim promjenama rasporeda.

„Razdoblje trendova” nalazi se uz naslov povijesnog prikaza u Trendovima. Njegov postojeći raspon koriste registrirani linijski, dvostruki i vremenski grafovi i tjedni volumen (`setChartDateRange`). Zdravstvena povijest prima postojeći događaj `analytics:range`. Usporedbe 7/28 dana, povijest od 84 dana, osobne reference i lokalne kontrole Prehrane imaju vlastita pravila.

## Ikonografija

Za aktivnosti je mjerodavan normalizirani podtip i zastavica `isSauna`. Kalorije i vrste kalorija dolaze iz istog zapisa kao prije. Simbol uz mikronutrijent služi identifikaciji retka. Dosadašnji izračun odlučuje postoje li usporedive jedinice i referenca. Kalij nosi K, vitamin K oznaku Vit K.

Katalog sadrži 20 prethodnih i 24 dodatne ilustracije. Svaka je lokalni SVG iz direktorija Color u Microsoft Fluent Emoji, revizija `1ffb34c752ecf5d402f04cfb4b392c77f57c54bc`. Pri uvozu je provjeren svaki Git blob. Licenca se isporučuje na `/licenses/fluent-emoji.txt`. Pretraga koristi hrvatske nazive, sinonime i normalizaciju dijakritika. Prikaz nepoznatog ID-a koristi ilustraciju zdjele. Model recepta mijenja se tek korisničkim odabirom.

Dodani su grožđe, limun, kivi, mango, breskva, rajčica, krastavac, krumpir, palačinke, vafl, baguette, kroasan, sendvič, grah, riža s curryjem, juha s rezancima, varivo, sir, maslac, kesten, keks, kava, čaj i sok.

## Aktivacija nakon pregleda i povrat

1. Zabilježiti odobreni SHA kandidata i kontrolne zbrojeve QA manifesta i resursa. Provjeriti da aktivna produkcijska grana i manifest odgovaraju pregledanom polazištu te očuvati korisničke lokalne datoteke.
2. Prema postojećem operativnom postupku izraditi i provjeriti sigurnosnu kopiju i spremiti aktivni izvor, HTML, manifest i sve njegove resurse. Točka povrata je kompletan **GPS-20261210-decision-freshness-01**.
3. Prenijeti odobrene promjene iz development grane, upisati produkcijski release ID i izvorni SHA, prenijeti provjereni build. Zadržati hashed resurse prethodnog izdanja za već otvorene tabove. Postojećim postupkom aktivirati servis i poslati odobreni commit.
4. Lokalno i preko Tailscalea provjeriti HTML, manifest i njegove resurse. Otvoriti sva četiri modula, odluku istoga datuma, detalj trčanja i recept. Provjeriti stari otvoreni tab s odgođenim modulom, dijagnostiku i SQLite integritet te strane ključeve.
5. U slučaju regresije vratiti prethodni izvor, aktivni build i manifest iz sigurnosne kopije, ponovno pokrenuti servis i ponoviti provjere. Ovo izdanje nema promjenu sheme. Povrat UI-a čuva zapise nastale tijekom korištenja.

## Fizički uređaj · OPEN

Na Androidu s Gboardom ili iPhoneu sa sistemskom tipkovnicom otvoriti dugačak dnevnik. Pomaknuti zadnju akciju iznad donje zone. Otvoriti unos obroka i pretragu ikona, upisati tekst, rotirati uređaj i zatvoriti tipkovnicu. Provjeriti povrat fokusa i skrola, prostor uz sistemsku gestu, oba načina spremanja i ponovni ulazak iz pozadine. Zabilježiti model, OS i preglednik uz svako odstupanje. Koristiti QA dnevnik za probno spremanje.

## Regresijska provjera kandidata

Završni build prošao je 274 backend testa, Svelte/TypeScript provjeru (0 pogrešaka i 0 upozorenja) te svih 262 Chromium scenarija u četiri odvojene QA baze. Ciljani Firefox paket ima 32 scenarija za donju navigaciju, uvećane oznake, promjenu orijentacije, sinkronizaciju odluke, povrat iz referentne aktivnosti, prikaz energije, uređivanje recepta i galeriju obroka. Vite javlja upozorenje o veličini izdvojenog ECharts paketa.

Raspored je provjeren pri 320 × 740, 360 × 800, 390 × 844, 430 × 932, 768 × 1024, 1366 × 768 i 1920 × 1080 CSS px. Test provjerava rubove navigacije, vidljivost zadnje akcije, aktivnu podsekciju nakon ručnog skrola i povratka te očuvanje URL parametra. Provjere obuhvaćaju zaključavanje pozadine modala, vidljivo polje i gumb uz simuliranu tipkovnicu, simulirani sigurni odmak i uvećane oznake nakon rotacije. Odvojeno su izvršene provjere arhivskog vremena pojedinog mjerenja, promjene polazišta, kasnih odgovora, isteka, ponoći i učitavanja zatvorenog odjeljka na zahtjev.

Test izbornika dekodira sva 44 lokalna SVG-a, provjerava različite URL-ove i svih 20 prethodnih ID-eva. Sintetički recept s nepoznatim spremljenim ID-em prikazuje zamjenu, dopušta izričit povrat zadane ikone i čuva vrijednost stare verzije recepta. Test energetskog prikaza uspoređuje trkačku, biciklističku, sauna i neutralnu ikonu, dugačak naziv te stvarnu nulu u kcal.

## Mjerenje u QA

Isti sintetički podaci, lokalni poslužitelj i Chromium. Za svaki prolaz korišten je novi kontekst preglednika s isključenim service workerom. Tablica prikazuje medijan pet mobilnih prolaza pri 390 × 844. Jedan dodatni desktop prolaz pri 1366 × 768 po verziji dokumentiran je u galeriji. Vrijeme uključuje Playwright radnju i čekanje definiranog UI stanja.

| Mjerenje | Decision freshness | App Shell |
|---|---:|---:|
| Otvaranje Pregleda, ms | 290 | 285 |
| Otvaranje odluke, ms | 163 | 122 |
| Prijelaz u Trening & Load, ms | 96 | 103 |
| Prijelaz u Laboratorij, ms | 84 | 143 |
| Prijelaz u Prehranu do spremnog prikaza, ms | 1467 | 1468 |
| Otvaranje izbornika ikona, ms | 86 | 230 |
| Početni prijenos, bajtovi | 178720 | 180088 |
| API zahtjevi na Pregledu | 3 | 3 |
| SVG resursi na Pregledu | 0 | 0 |
| Zahtjevi zatvorene odluke | 0 | 0 |
| API zahtjevi kroz cijeli tok | 19 | 19 |

U cijelom toku do otvorenog izbornika preglednik je učitao 20 odnosno 44 različita SVG-a. Novi katalog dodaje 310.178 bajtova izvornih lokalnih ilustracija. Tijekom oba mjerenja bilo je nula zahtjeva prema vanjskim domenama. Analitički API i operacije Garmin, FIT i AI zadržavaju prethodni opseg. Usporedba opisuje lokalni sintetički tok, s malim brojem ponavljanja.

Mjerenja u tablici odnose se na pregledani kandidat 911a987. Vrijeme izbornika počinje neposredno prije Playwright klika na okidač i završava nakon potvrde vidljivosti dijaloga. Spremnost tražilice i dekodiranje ilustracija nisu uvjeti završetka. Uzrok razlike u izmjerenim vremenima izbornika i Laboratorija nije utvrđen.

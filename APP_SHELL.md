# App Shell i navigacija

## Zadani prikaz V1.1

Za Pregled se koristi osam prilagodljivih kartica, uključujući `day-movement` s procjenom gubitka znojem. Na uskim zaslonima naziv aplikacije se sažima. Datum, osvježavanje i dnevni prečaci ostaju dostupni. Stari prikazi ostaju radi ranijih adresa.

## Povijest koncepata

Koncepti Pregleda provjereni su na polazištu `2ace9ac` s postojećom Analizom trčanja. Postupak pregleda koristi izolirani servis, privremene SQLite baze i sintetičke odgovore.

## Tri prikaza odabranog dana

| Adresa | Redoslijed i namjena |
|---|---|
| `/?pregled=dan` | **A · Moj dan** otvara Garminov uvid i četiri signala. Ispod njih slijede Runna, prognoza, plan i izvedba, ciljevi te kretanje energije. |
| `/?pregled=tijek` | **B · Tijek dana** prikazuje noć i ostvarene aktivnosti po vremenu, uz odvojen nadolazeći plan. Na širokom zaslonu desno je interaktivni graf Body Batteryja. |
| `/?pregled=trening` | **C · Trening** otvara izvorne upute i prognozu za termin treninga, uz ostvareno trčanje i Garminovo opterećenje. |

Bez parametra otvara se [Pregled V1.1](PREGLED_V1.md). Klasični raspored ostaje na `/?pregled=klasicni`. Adrese A, B i C služe usporedbi. Stara sidra otvaraju sklopljene izvorne prikaze.

Sve varijante dijele podatke za isti datum. Model `overviewHealth` odvaja izostanak mjerenja, zabilježenu nulu, djelomičan i stariji zapis. Podaci za san, stres, disanje, SpO₂, hidrataciju, katove, puls, energiju i VO₂ max stižu iz postojećeg odgovora za dan. Temperatura kože i dnevni upitnik koriste postojeća zasebna čitanja. Polje `normalized.overviewZones` dodaje vrijeme po zoni i broj trčanja s podatkom, za dan i sedam dana. Računa se prije nego postojeći zbirni prikaz pretvori izostale vrijednosti u nulu.

`overviewTraining` odvaja aktualni raspored od arhiviranog plana i ostvarenih aktivnosti. Ako postoji termin, prognoza za Bjelovar uzima pripadajući sat. Za buduće dane prikazuju se plan i dostupna prognoza. Izvedba, uvjeti na ruti, prehrana i oporavak za konkretno trčanje otvaraju se kroz postojeći mehanizam `analyseRun` i sidro `run-analysis`. Prijenos uključuje ID, vrstu i datum odabranog trčanja. Drugi sportovi vode samo na svoje detalje.

Stare adrese s prefiksom `lab-recovery-` otvaraju detalje Pregleda i čuvaju postojeće oznake stranica. Laboratorij sadrži nalaze i EKG pretrage. Arhiva nalaza dohvaća se tek nakon otvaranja Laboratorija.

## Karta alata i dubokih poveznica

ID u zadnjem stupcu može se dodati adresi iza znaka `#`. Poveznice na cijeli modul koriste `view-overview`, `view-performance`, `view-nutrition` i `view-lab`. Parametri prije znaka `#` pripadaju postojećoj adresi.

| Skupina | Alati, uključujući proširive prikaze | Sidra i lokalne putanje |
|---|---|---|
| Pregled · Danas | Sažetak odabranog dana, san, Body Battery, noćni HRV, RHR, datumi, izvori i svježina | `overview-today`, `daily-signals` |
| Pregled · Trening | Današnji trening, namjera i potvrda osjećaja, pravila, izvori i prethodni dani, datirani Runna plan, sljedeći i ostali treninzi, izvorne upute i lokalna prognoza | `training-plan`, `training-decision` |
| Pregled · Oporavak | Doprinosi oporavku, zajednički dnevni pregled, kratkoročna zdravstvena usporedba, mjesečne osobne reference, tjedni trendovi, kontekst kože i ostali dnevni sažeci | `health-overview`, `health-weekly-trends`, `daily-summary`. Poveznice otvaraju pojedinačne detalje u Pregledu |
| Pregled · Aktivnost | Koraci, intenzivne minute, aktivne kalorije i njihovi ciljevi | `activity-goals` |
| Pregled · Detalji i postavke | Sklopljena skupina dodatnih alata. Poveznica otvara odabrani alat i odgovarajuću podkarticu | `overview-details` |
| Pregled · Detalji · San i oporavak | San i Sleep Debt, struktura noći, signali oporavka, dnevni Body Battery, stres, Osobna baza, zdravstvena povijest i zajednički pregled oporavka | `sleep-recovery`, `body-battery-day`, `lab-recovery-panel-sleep`, `lab-recovery-panel-recovery`, `lab-recovery-panel-stress`, `lab-recovery-panel-baseline` |
| Pregled · Detalji · Dnevnik | Osjećaj, umor, dnevni kontekst, događaji, osobni obrasci i trend check-ina | `daily-check-in`, `journal-sources-disclosure` |
| Pregled · Detalji · Mjerenja | Tjelesna masa i noćna temperatura kože s pokrivenošću | `lab-measurements`, `measurements-disclosure`, `garmin-measurements`, `skin-temperature` |
| Pregled · Detalji · Analize | Korelacije, tablice, mjesečni osobni izvještaj, usporedba četverotjednih razdoblja, sportski miks i intenzitet | `correlation-lab`, `lab-deep-dive`, `advanced-analytics-disclosure` |
| Pregled · Detalji · Zone i izvori | Postavke trkačkih zona, status i podrijetlo dostupnih izvora | `running-zones`, `data-sources` |
| Trening & Load · Plan | Plan i izvedba, proteklih 30 i sljedećih 14 dana, Runna arhiva i tjedni plan, kalendar trčanja, ritam, monotonija i strain | `performance-plan`, `plan-and-execution`, `training-patterns` |
| Trening & Load · Aktivnosti | Popis i odabir treninga, detalji, oprema aktivnosti, RPE i bilješke, pokrivenost, grafovi, izvedeni krugovi i koraci, tempo i puls, cijeli trening, ručni raspon i prijedlog ujednačenog tempa | `activity-details`, `gear-activity-disclosure`. Lokalne kontrole ostaju uz otvorenu aktivnost |
| Trening & Load · Opterećenje | Training Status, akutno i kronično opterećenje, Running Tolerance, tjedna udaljenost prema sportu, vrijeme u HR zonama, Load Focus, Endurance Score, VO₂ max | `training-load` |
| Trening & Load · Usporedbe | Pretraživanje i ručni odabir trčanja, automatske usporedbe 7/28 dana, uključivanje trake, povijest 84 dana, promjene izvedbe i dinamike te povratak iz referentne aktivnosti | `running-comparison`. Jedna instanca komponente montira se pri prvom otvaranju |
| Trening & Load · Trendovi | Tjedni osvrt, odgovor na trening, Trendovi i forma, treninzi kroz vrijeme, Race Predictor, Running Economy, dob kondicije i osobni rekordi | `training-trends`, `weekly-review`, `weekly-plan-disclosure`, `performance-trends`, `performance-trends-disclosure`, `garmin-performance-profile`, `history-window-control` |
| Trening & Load · Oprema | Aktivna i povučena oprema, kilometraža, istrošenost i evidentirani pragovi | `gear-overview` |
| Laboratorij · Nalazi | Unos i uvoz, pregled prije spremanja, arhiva, usporedba i objašnjenja laboratorijskih nalaza | `blood-labs` |
| Laboratorij · ECG pretrage | Garminova ECG očitanja, odabir zapisa i prikaz signala | `ecg-exams` |
| Prehrana · Moj dan | Energija, makronutrijenti, vitamini i minerali, dnevnik, unos obroka, fotografije, potvrda potpunosti, trendovi i zajednička analiza prehrane, oporavka i izvedbe | `nutrition-overview`, `nutrition-diary`, `nutrition-trends` |
| Prehrana · Potrošnja | Dnevna potrošnja, Garminovi energetski podaci, lokalni trendovi i kontekst ciljeva | `nutrition-consumption`, `nutrition-planner` |
| Prehrana · Kuhinja | Recepti, uređivanje i odabir ikone, priprema, porcije, kuhanje i AI recepti | `nutrition-recipes`, `nutrition-prep`, `nutrition-portions`, `nutrition-ai-recipes` |
| Prehrana · Zalihe | Stanje, kupovina, katalog i povijest kretanja zaliha | `nutrition-inventory`, `nutrition-shopping`, `nutrition-catalog`, `nutrition-inventory-history` |

## Vlasništvo nad prikazom

Pregled ima pet prečaca. Zadnji, „Detalji”, otvara dodatne alate. Identifikatori koji počinju s `lab-` zadržani su radi starih poveznica. Ti alati sada pripadaju Pregledu. Za pregled sažetka, povijesti, upitnika, temperatura i izvora podataka ne traže se laboratorijski nalazi. Povijest se učitava tek kada je njezin panel otvoren. Laboratorij i dalje zasebno dohvaća nalaze pri približavanju arhivi. ECG i tjelesna masa koriste zajednički odgovor Garminova profila.

`dashboardViews.ts` zadržava module, hash, podsekcije, tipkovničke naredbe i pozicije po modulu. Postojeće čvorove grupira u redoslijedu sekundarne navigacije. `main.shell.dataset.activeView` i dalje objavljuje aktivni modul. `main.ts` montira Svelte komponente na postojeća odredišta u skladu s njihovom vidljivošću. Premješteni „Današnji trening” ima jednu instancu. Događaji promjene izvora i navigacije i dalje se objavljuju na prozoru.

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

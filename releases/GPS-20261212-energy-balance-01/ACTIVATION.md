# Energija u dnevniku prehrane

Izdanje **GPS-20261212-energy-balance-01** · izvor `40ee06b375d2778ff70d8e1e15ff61639328ae64` · prethodno [GPS-20261212-training-nutrition-02](../GPS-20261212-training-nutrition-02/ACTIVATION.md), Git `56f8677ca7a41b04250e65a302996b066554b59d`.

[Manifest i SHA-256](release-manifest.json) · [Rezultati](verification.json)

## Što korisnik dobiva

U **Prehrana → Moj dan → Energija** tri prstena prikazuju unesene kalorije, odabranu referencu i razliku s predznakom. Prvi prikaz je Prehrambeni cilj. Odabir ostaje pri promjeni datuma dok je modul otvoren. Energetska bilanca uspoređuje unos s dosad izmjerenom potrošnjom. Procjena za cijeli dan prikazuje se zasebno. Dodir, klik ili Enter otvaraju detalje, a Zatvori i Escape vraćaju na grafikon. Na uskim ekranima legenda se čita u detaljima.

Četiri trake dijele skalu od 0 do 200 %. Crta je na 100 %, blaža boja označava višak, a strelica nastavak iznad 200 %. Poznate vrijednosti vlakana, nedostajući podaci, procjene i pojedinačni doprinosi ostaju dostupni. Crtica označava nepoznatu količinu. Stvarna nula ostaje prikazana kao 0. Usporedba ugljikohidrata iz neusklađenih deklaracija ostaje okvirna.

## Put podataka i odluke

Prethodna kartica prikazivala je jedan luk prema cilju i preostale kalorije. API dnevnika uključuje i još nerealizirane porcije zbog planiranja. Kad ih ima, servis sada iz istih snimaka daje zaseban `recorded` s evidentiranim vrijednostima i vlaknima, a skupni odgovor daje `recordedKcal`. Izvorni zbrojevi za planiranje, vitamini i minerali, pojedinačni treninzi, prekidač potpunosti i postojeće rute ostali su dostupni. Nema nove tablice, migracije, novih ovisnosti ni paralelne sinkronizacije.

`NutritionShell` i dalje vodi datum, nastavke osvježenja i predmemoriju. `energyBalance.ts` i `energyWeek.ts` povezuju dnevne vrijednosti s prikazima. Izabrani dan čita se iz postojećeg dnevnika i odgovora energije istog datuma. Tjedan koristi dva skupna čitanja za prethodnih šest kalendarskih dana, tek nakon otvaranja. Promjena datuma prekida zastarjele zahtjeve. Predmemorija raspona koristi postojeći dailyRead s istekom od 60 s i invalidacijom nakon izmjena. Novi grafikoni su prilagodljivi SVG elementi u Svelteu. Ne učitavaju ECharts na prvom otvaranju dnevnika i nemaju zasebne instance ili timere.

| Prikaz | Izračun |
|---|---|
| Uneseno | kcal iz stvarnih unosa hrane i pića. Poništeno i samo planirano izostavlja se. |
| Udjeli | Grami proteina × 4, usporedivih ili dostupnih ugljikohidrata × 4 i masti × 9 podijeljeni zbrojem poznatih doprinosa. Deklarirane kcal ostaju neovisne o procjeni, vlaknima, poliolima, alkoholu i zaokruživanju. |
| Potrošnja | Mirovanje + aktivno, a ako nema obje komponente, raspoloživi Garminov ukupni iznos. U tjednom upitu sumComponents traži isti način izračuna. Ostali klijenti zadržavaju prethodni odgovor. |
| Aktivno | Ako su popis i aktivne kalorije svih treninga potpuni, a njihov zbroj nije veći od dnevnog aktivnog iznosa, preostalo je aktivno izvan treninga. Ukupne kalorije treninga ne dodaju se. |
| Projekcija danas | Aktivno dosad + jučerašnja potrošnja u mirovanju. Projekcija ne ulazi u bilancu. |
| Odstupanje i bilanca | Unos − cilj ili unos − potrošnja. Prsten dijeli manju vrijednost i apsolutnu razliku prema većoj vrijednosti. Ako su obje nula, razlika je nula i nema udjela. |
| Tjedan | Prosjeci zasebno koriste dane s odgovarajućim podatkom. Kumulativni zbroj uzima potvrđene dnevnike s unosom i potrošnjom za cijeli dan. Današnje stanje ostaje prikazano u dnevnom retku. |

## Dinamički cilj prije i poslije

U oba izdanja ručni cilj vrijedi od datuma iz profila. Garminov način računa medijan valjanih pozitivnih vrijednosti mirovanja iz prethodnih sedam kalendarskih dana i dodaje aktivnu dnevnu potrošnju jednom. Nedostupna baza ili aktivnost ostavlja cilj nepoznatim. Dan s 0 aktivnih kcal koristi samo bazu. Privremeni cilj mijenja se tijekom dana, a potvrđeni povijesni cilj koristi postojeću spremljenu vrijednost. Struktura se prikazuje samo kad raspoloživi izvor potvrđuje cijeli zbroj. Zamrznuti se cilj ne rekonstruira iz novih mjerenja.

Prije je prisilno osvježavanje osvježilo energiju, a zasebni raspon izvora za cilj mogao je ostati u predmemoriji. Sada eksplicitni zahtjev za dnevnik prenosi force do postojećeg Garminova izvora cilja. Po povratku u prikaz provjerava se i istek privremenog dnevnika. Zadržano je ograničeno čekanje na izvor kako spor odgovor ne bi blokirao dnevnik. Kad izvor nije spreman, cilj može privremeno ostati nedostupan.

Ciljevi u gramima ostaju iz korisničkih postavki. Ako su zadani udjeli, formula ostaje kcal cilja × udio / (100 × faktor), s faktorima 4, 4 i 9 i preciznošću 0,001 g. Stoga i proteini rastu uz veću potrošnju samo kad je zadan postotni udio. Uvođenje automatskog cilja po kilogramu ili preraspodjele dodatnih kcal tražilo bi izričitu postavku za taj način. Ova isporuka ne mijenja omjere, tjelesnu masu, sportske korekcije ili osobne ciljeve.


## Provjere završnog artefakta

- Svelte i TypeScript prošli su bez pogrešaka i upozorenja. Produkcijski Vite build prošao je uz upozorenje o veličini postojećeg paketa ECharts. Odmah nakon izgradnje zabilježen je SHA-256 za svaku od 159 datoteka. U produkciju su prenesene iste provjerene datoteke.
- Backend je prošao 326 provjera na izoliranim podacima. Chromium je prošao svih 372 scenarija u odvojenim skupinama, a Firefox 42 ciljane provjere. Prošli su iz prvog prolaza.
- Brojke na ovoj stranici odnose se na izvor 40ee06b375d2778ff70d8e1e15ff61639328ae64. Na master su u međuvremenu stigle dorade Zaliha i analize prehrane oko treninga. Obje su uključene u završnu provjeru. Na prethodnom kandidatu d2bc372 pod opterećenjem su bila osjetljiva tri testa za pretragu recepata, barkod i skrolanje. Sva tri prošla su u izdvojenom ponavljanju bez promjene pragova. Ti se rezultati ne pribrajaju završnim brojkama.
- Prikazi na širinama 320, 360, 390, 430, 768, 1024, 1440 i 1920 CSS px provjereni su u pregledniku. Pregledane su snimke pri širinama mobitela, tableta i računala. Dodir je emuliran. Fizički telefon ostaje OPEN. Naknadno na Androidu ili iPhoneu otvoriti detalje svakog prstena, zatvoriti prikaz, promijeniti datum, proširiti tjedan, zakrenuti uređaj i provjeriti dohvat posljednje kontrole.

| Scenariji iz zahtjeva | Dokaz |
|---|---|
| 1–4 | Test modela provjerava manjak, višak, jednakost i različit predznak u odnosu na cilj i potrošnju. |
| 5–10 | Prazan dnevnik, odvojene stvarne i planirane porcije, nepotpuni i višestruki treninzi, nepoznati Garmin, djelomična vlakna i nejednaki zbrojevi kcal iz makronutrijenata i deklaracije. |
| 11–12 | Testovi izračuna na 0, 50, 100, 150, 200 i 300 %, nepoznati i nulti nazivnik, dodir na mobilnom prikazu s 300 %. |
| 13–18 | Stvarni izolirani API upisuje, mijenja i poništava unos. Kontrolirani odgovori simuliraju osvježenje, zakašnjeli datum, povrat iz predmemorije, prekid mreže i oporavak. |
| 19–23 | Promjene načina, otvaranje, zatvaranje i ponovno otvaranje, praznine u tjednu, promjena sata, povijesni i privremeni ciljevi te osam širina. |
| 24–28 | Prijelaz na vitamine, Garminove aktivnosti, potvrda i ponovno otvaranje dnevnika, novo montiranje i jednakost API odgovora s dnevnim i tjednim čitanjem. |

## Mjerenje zahtjeva

Chromium na zasebnom lokalnom QA poslužitelju, novi kontekst i sintetička energija, tri ponavljanja po izdanju. Od ulaska na #nutrition-overview do prikaza odgovora o aktivnostima, u ms, prije [426, 256, 242] i poslije [389, 260, 260]. Odvojene serije osjetljive su na opterećenje računala. Dodatna naizmjenična provjera koristila je isti QA poslužitelj i preglednik, posluživanje lokalnih resursa iz oba manifesta, jedan par zagrijavanja i osam mjerenih parova. Medijan do prikaza istog odgovora bio je 210 ms prije i 224,5 ms poslije. To su lokalne provjere, bez mjerenja vremena odziva Garminove mreže.

| Radnja | Prije | Poslije |
|---|---:|---:|
| Otvaranje dnevnika | 3 | 3 |
| Promjena načina | nije postojala | 0 |
| Prvo proširenje tjedna | nije postojalo | 2 |
| Ponovno otvaranje iz predmemorije | nije postojalo | 0 |

Otvaranje čita profil, dnevnik i energiju. Tjedan učitava analytics i trends/expenditure, bez sedam pojedinačnih dohvata. Broje se HTTP pozivi iz preglednika. Pozadinski Garminovi izvori, nastavci i ručno prisilno osvježavanje ovise o stanju izvora i predmemorije.

Usporedba odabranog datuma nije dodala pozive. Medijan u uparenim lokalnim mjerenjima porastao je za 14,5 ms. Ukupna veličina izgrađenih datoteka povećala se s 3.464.797 na 3.486.081 bajt. To uključuje i resurse koji se učitavaju naknadno.

## Ograničenja

Prethodno aktivna lokalna datoteka NutritionRecoveryComparison.svelte ostaje izvan Gita. Njezin SHA-256 naveden je u manifestu i kopija je sačuvana u privatnoj mapi overlay. Za ponovnu izgradnju na drugom računalu potreban je i taj izvor. Pri ranijem probnom ponavljanju Vite izgradnje razlikovala su se neka minificirana imena i povezani sažeci. Stoga za povrat koristiti arhivirane datoteke.

## Isporuka i oporavak

Produkcijski master preuzet je brzim pomakom na provjereni izvor. Zbog promjene Python modula ponovno je pokrenut postojeći zadatak Garmin Performance Studio. Posluženi HTML, manifest, ostali resursi i health provjereni su lokalno i na Tailscaleu. Svaka adresa vratila je svih 159 datoteka s očekivanim SHA-256. Sačuvano je 2544 ranijih resursa za otvorene kartice. Iz prethodnog izdanja provjereno je i svih 35 starih resursa koji više nisu dio aktualnog manifesta na objema adresama. Provjere stvarnih API odgovora i prikaza napravljene su bez upisa probnih podataka.

Pri prvoj lokalnoj provjeri odmah nakon pokretanja poslužitelja dnevnik je imao potrošnju, a Garminov cilj još nije bio dostupan. Prikaz je odgovarao API-ju. Dnevnik čeka izvor cilja najviše jednu sekundu i ne sprema nedostupan Garminov cilj u predmemoriju. Prvo otvaranje preko Tailscalea i drugi prolaz na obje adrese imali su i cilj i potrošnju. Provjereni su iznosi sva tri prstena u oba načina, detalji, prelazak na vitamine i povratak, sedam datuma s vrijednostima iz stvarnih odgovora i kumulativni zbroj. Lokalni preglednik imao je širinu 1440 px, a preglednik za Tailscale 390 px. Nije bilo pogrešaka konzole, HTTP pogrešaka u provjeri ni iznimki servera.

SQLite kopija i aktivna baza prošle su provjeru integriteta i stranih ključeva. Usporedba je pronašla 49 potpuno nepromijenjenih tablica od 49. Nema razlika ni izgubljenih ključeva. U izvještaju nema sadržaja privatnih zapisa. Usporedba je provedena u transakciji samo za čitanje.

U direktoriju backups/GPS-20261212-energy-balance-01 nalaze se prije i poslije paketi sučelja, prethodni promijenjeni izvori, provjerena kopija before.sqlite3 i skripta za povrat. Za povrat ovog izdanja najprije potvrditi da je još aktivan isti build i da na promijenjenim datotekama nema naknadnih izmjena. U korijenu instalacije pokrenuti `py -3.14 backups/GPS-20261212-energy-balance-01/deploy.py rollback`. Skripta provjerava sažetke, vraća prethodni ulazni HTML i tri Python modula, pokreće postojeći zadatak i provjerava stare resurse na obje adrese. Nakon operativnog povrata uskladiti Git reverznim commitom izvora 40ee06b375d2778ff70d8e1e15ff61639328ae64 uz provjeru naknadnih izmjena. Baza ostaje aktivna kako bi se očuvali novi unosi.

## Izmijenjene i nove datoteke aplikacijskog commita

- `frontend/src/lib/dailyNutritionCache.ts`
- `frontend/src/lib/energyBalance.ts`
- `frontend/src/lib/energyWeek.ts`
- `frontend/src/lib/nutritionApi.ts`
- `frontend/src/nutrition/DailyEnergyCard.svelte`
- `frontend/src/nutrition/DaySkeleton.svelte`
- `frontend/src/nutrition/EnergyDonut.svelte`
- `frontend/src/nutrition/EnergySummary.svelte`
- `frontend/src/nutrition/NutritionShell.svelte`
- `frontend/src/nutrition/WeeklyEnergyTrend.svelte`
- `nutrition/garmin_adapter.py`
- `nutrition/routes.py`
- `nutrition/service.py`
- `tests/e2e/energy-balance.spec.ts`
- `tests/e2e/nutrition-energy-card.spec.ts`
- `tests/test_nutrition.py`

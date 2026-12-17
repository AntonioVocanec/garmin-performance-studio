# Personal Readiness Research V2.0

## Zaštita alata pri redizajnu Trening & Load

**Drugi razgovori smiju samo premjestiti cijeli alat i njegovu stavku u navigaciji.** Razvoj je pauziran. Samo izvorni Codex razgovor `01a27e53-16f3-7302-aba9-d3b57823b648` smije mijenjati kod, unutarnji izgled i ponašanje alata. Ako ne možeš potvrditi da radiš u tom razgovoru, vrijedi samo dopuštenje za premještanje.

- Premjesti sekciju zajedno s komentarom o zaštiti. Sačuvaj `#training-readiness`, `#training-readiness-panel`, `#training-readiness-root` i postojeće poveznice. Zaštita vrijedi i na novoj lokaciji.
- Sačuvaj tekstove, kontrole, odabir datuma i očitanja, izračune, izvore podataka, API, sinkronizaciju, offline verziju i testove ponašanja. Pravilo obuhvaća i posredne izmjene kroz zajedničke stilove, komponente i servise.
- Nakon premještanja provjeri otvaranje iz navigacije i izravnom poveznicom. **Garmin i Runna** mora ostati glavni prikaz, a **Istraživanje** i **Kalendar** podtabovi koji čuvaju odabrani datum. Ako premještanje zahtijeva promjenu unutar alata, ostavi alat na mjestu i prijavi nalaz za izvorni razgovor.

## Otvaranje alata

U **Trening & Load → Spremnost** (`#training-readiness`) alat se otvara na glavnom prikazu **Garmin i Runna**. Podtabovi **Istraživanje** i **Kalendar** dijele isti odabrani datum. Odabir datuma u kalendaru vraća prethodni prikaz. Alat koristi vlastiti pomični raspon od 90 dana, neovisno o datumu Pregleda.

## Spremnost V2 u produkcijskom sučelju

Glavni prikaz povezuje odabrano Garminovo očitanje, šest čimbenika i dostupne Runna planove. **Zadnje očitanje** otvara posljednji stvarni zapis, čak i kad zadnji dan u snimci nema mjerenja. Strelicama se prelazi na susjedni dan. Odabir vremena mijenja detalje očitanja, a jutarnja usporedba u Istraživanju zadržava svoju referencu. Kalendar razlikuje dane bez očitanja, dane bez jutarnje ocjene i dane s više buđenja. Izbor prvog ili zadnjeg buđenja mijenja prikaz jutarnjih vrijednosti u kalendaru.

Pri prelasku između prikaza ostaju odabrani lokalni datum i očitanje. Promjena datuma Pregleda ne filtrira arhivu Spremnosti. Pri osvježavanju istog raspona alat traži ručno odabrano očitanje prema vremenu i vrsti zapisa. Kod promjene početka raspona ponovno se otvara početni prikaz.

Nedostupna ocjena ostaje bez vrijednosti. Plan bez zabilježene izvedbe i budući trening ne dobivaju izmišljenu ocjenu. Nepotpuna snimka ne zamjenjuje posljednju ispravnu. Alat koristi Garminove izvorne ocjene i ne izračunava zamjenski rezultat.

Za samostalnu provjeru redizajna iz postojeće privatne snimke `tmp/readiness-research.json` pokreni `node scripts/build-readiness-preview.mjs --integration`. Izlaz `tmp/Training-Readiness-Oporavak.html` sadrži samo alat i ostaje izvan Gita i produkcijske izgradnje. Za sintetičke testove najprije pokreni `pnpm preview:readiness`, zatim `node --test tests/readiness*.test.mjs`.

## Produkcijski dohvat

`GET /api/analytics/training-readiness` vraća zadnju uspješnu snimku i stanje sinkronizacije uz `private, no-store`. Prvi posjet pokreće dohvat. Poslužitelj sa spremljenom snimkom provjerava svake minute treba li osvježiti podatke nakon 30 minuta ili pri promjeni dana u Zagrebu. Otvoreni panel provjerava stanje svake minute, a tijekom dohvata češće. **Osvježi spremnost** pokreće ručni dohvat najviše jednom u minuti uz poštovanje Garminovog ograničenja zahtjeva. Nakon neuspjeha automatski pokušaj slijedi za pet minuta ili kasnije ako izvor traži dulju stanku.

Garmin Connect daje očitanja spremnosti. Runna, aktivnosti, prehrana i oporavak čitaju se iz lokalne arhive u jednoj SQLite transakciji za čitanje. Ažurnost tih izvora ovisi o zasebnoj sinkronizaciji aplikacije. Privatni sažetak sprema se atomarno uz bazu s nastavkom `-readiness.json`. Ostaje izvan Gita i statičkih resursa. Ne mijenja se shema baze. Ako dohvat ne uspije ili se izgubi cijeli ranije izmjereni dan u rasponu, aplikacija prikazuje upozorenje i zadržava zadnju uspješnu snimku.

## Samostalna probna verzija

Otvori `tmp/Training-Readiness-V2.0.html`. Prikaz **Istraživanje** povezuje prehranu prethodnog dana, noć prije buđenja, spremnost na dan treninga i izvedbu. **Garmin i Runna** otvara očitanja, plan i promjene čimbenika. U **Kalendaru** odaberi drugi dan. Svi podaci ostaju u privatnoj HTML datoteci. Datoteka se ne osvježava automatski.

## Odabir podataka

- Dnevnik pripada prethodnom kalendarskom danu. NutritionService vraća samo evidentirane unose. Poništene i neostvarene planirane stavke ne ulaze u zbroj. Za graf su potrebni zaključen dnevnik bez procijenjenih unosa i podatak za odabranu mjeru u svakoj stavci. Za ugljikohidrate koristi se izvorni zabilježeni ukupni unos. Različite deklaracije mogu upotrebljavati različite definicije ugljikohidrata. EU preračun se ne pribraja.
- Jutarnja spremnost u istraživanju uvijek koristi prvo buđenje. Odabir zadnjeg buđenja odnosi se samo na kalendar i detalje. Trajanje sna i noćni HRV dolaze iz dnevne arhive oporavka. Ako se arhivirana ocjena sna razlikuje od prve jutarnje, prikazuje se upozorenje i podaci o snu izostavljaju se iz grafa za taj datum. Tjedni HRV je zaseban Garminov podatak uz prvo buđenje.
- Trčanja su dostupna i bez Runna potvrde. Za usporedbe izvedbe potreban je isti potvrđeni tip trčanja iz plana. Koriste se samo raniji datumi, najviše jedno usporedivo trčanje po datumu. Izračun koristi pravila modula Analiza trčanja za udaljenost (±10 %), uspon (±20 m), puls (±5 bpm pri usporedbi tempa) i tempo (±10 s/km pri usporedbi pulsa). Usporedba ne kontrolira sve razlike u ruti, vremenu i intenzitetu. Spremnost prije starta je zadnje očitanje s primarnog uređaja unutar prethodnog sata. Izvedba se temelji na Garminovim prosjecima cijelog trčanja.
- Prikaz obuhvaća do 14, 30 ili 90 dana zaključno s odabranim datumom. Ujutro se analiziraju svi valjani parovi uključujući odabrani dan. Za izvedbu je odabrano trčanje izvan referentne skupine. Medijan izvedbe računa se na svim odgovarajućim trčanjima, a medijan pojedine mjere samo ondje gdje je ona dostupna. Prikaz medijana u usporedbama traži najmanje tri primjera.

## Kako čitati graf

Za svaku kombinaciju prikazani su broj valjanih parova i ukupan broj kandidata. Spearmanov ρ računa se od 10 parova uz prosječne rangove kod izjednačenja. Kod konstantne mjere koeficijent je neodređen. Za svaki par ponavlja se račun bez njega. Prikazani minimum i maksimum opisuju osjetljivost na pojedini dan. Pragovi za prikaz i opis su urednički izbor. Ne testira se statistička značajnost. Ponavljajuća mjerenja iste osobe mogu biti ovisna, a vrijeme i vrsta treninga mogu dodatno utjecati na rezultate. Odnos ocjene sna i spremnosti djelomično je ugrađen u Garminov način izračuna.

## Izrada V2.0

`pnpm preview:research` osvježava Garminove podatke i povezuje ih s Runna, zdravstvenim i nutritivnim zapisima iz iste transakcije za čitanje. Iz postojeće snimke koristi `node scripts/build-readiness-preview.mjs --research`. Dodaj `--app` za izdvojeni probni dashboard. Svi privatni izlazi ostaju pod `tmp/`. U njih se ne izvoze nazivi obroka, tajni URL kalendara, identifikatori profila, tokeni ili identifikatori aktivnosti.

## Training Readiness Intelligence V1.2 · Garmin i Runna

Otvori `tmp/Training-Readiness-V1.2.html` izravno u pregledniku. Ova privatna datoteka uključuje zdravstvene podatke i treninge. Ako zadnji dan ima potvrđeno trčanje i odgovarajuće očitanje nakon cilja, alat se otvara na tom očitanju. Gumb **Zadnje očitanje** vraća najnoviji zapis. U okviru **Runna i spremnost** odaberi vrijednosti prije i poslije aktivnosti za pregled promjene.

## Podaci i ograničenja

- `pnpm preview:intelligence` učitava 90 dana iz Garmin Connecta i čita Runna kalendar i aktivnosti iz lokalne arhive aplikacije. Putanja baze može se zadati pomoću `GARMIN_DASHBOARD_DB_PATH`. SQLite se otvara samo za čitanje. Dohvat ne mijenja Runna kalendar, odluke o uparivanju ni aplikacijsku bazu.
- Postojeći pregled tjedna određuje izvođenje i izvor plana. Upute sačuvane unutar izvještaja o izvedbi posebno su označene. Ručne potvrde i jednoznačno podudarni izvještaji imaju prednost. Procjene po udaljenosti označavaju se zasebno. Nepovezane stavke ostaju vidljive. Raspored za sljedećih 13 dana prikazuje planove bez predviđanja spremnosti.
- Za svaku aktivnost početno očitanje je zadnje prije početka istog dana. Za završetak mora postojati jedinstveni zapis nakon aktivnosti između jedne sekunde prije i tri minute poslije izračunatog kraja. Tolerancija jedne sekunde pokriva zaokruživanje trajanja. Višestruki kandidati i dijeljena očitanja na cilju ostaju nepovezani. Vremenska blizina sama ne dokazuje uzrok promjene.
- Usporedba sličnih trčanja uključuje samo ranije potvrđene treninge istog naziva i planirane kilometraže. Oba očitanja moraju biti dostupna na primarnom uređaju, a prvo najviše 60 minuta prije starta. Medijan prikazujemo od tri primjera nadalje. To je opisni uzorak. Zaseban medijan jutarnje spremnosti koristi do 28 prethodnih dana.
- Garminove kratke poruke i prepoznati dijelovi dulje poruke prikazani su odvojeno od izračunatih promjena. Razlike ocjena čimbenika izražene su u postotnim bodovima. Nepoznate ocjene ostaju prazne. Razliku ukupne ocjene ne dijelimo među čimbenicima.

## Provjera

Za ponovnu izradu iz postojeće privatne snimke koristi `node scripts/build-readiness-preview.mjs --intelligence`. Opcija `--app` dodatno izrađuje probnu inačicu cijelog dashboarda pod `tmp/readiness-intelligence-app`. Ona služi provjeri navigacije uz simulirane odgovore. Za offline korištenje otvori samostalni HTML. Privatna snimka i oba izlaza ostaju pod `tmp/`, izvan redovnog builda i Gita.

```powershell
py -3.14 -m unittest discover -s tests -p "test_readiness*.py"
pnpm preview:readiness
node --test tests/readiness*.test.mjs
pnpm check
```

## Training Readiness V1.1 · privatna offline proba

Datoteka `tmp/Training-Readiness-V1.1.html` sadrži lokalnu snimku stvarnih podataka iz Garmin Connecta. Otvara se izravno u pregledniku bez poslužitelja, prijave ili interneta. Pristup datoteci omogućuje čitanje zdravstvenih podataka. Datoteka se sama ne osvježava. Ova faza ne mijenja aktivni dashboard ni njegovu bazu.

## Kako čitati očitanja

- Odabirom dana u kalendaru otvara se prvo buđenje. Ako postoji više buđenja, zvjezdica označava taj datum. Prekidačem se može odabrati zadnje buđenje umjesto prvog. Svaki dan daje najviše jednu ocjenu za prosjek.
- Gumb **Zadnje očitanje** vraća najnoviji zapis, uključujući naknadna ažuriranja. Raniji zapisi prije buđenja ostaju dostupni. Oznaka „Nakon aktivnosti” dolazi iz konteksta Garminova zapisa i ne određuje sport.
- Rasponi od 14, 30 i 90 dana završavaju datumom dohvata. Redoslijed unutar dana temelji se na polju `timestamp`. Lokalno vrijeme i datum dolaze iz `timestampLocal` i `calendarDate`.
- Svaki zapis nosi vlastite čimbenike. Ocjene, vrijednosti i postoci dolaze iz Garmin Connecta. Kratke poruke i kvalitativni opisi prevedeni su na hrvatski. Za HRV se prikazuju sedmodnevni prosjek i ocjena čimbenika. Kada Garmin ne pošalje ocjenu sna ili stresa, vrijednost ostaje nepoznata.
- Ako se `REACHED_ZERO` pojavi uz pozitivno trajanje, alat označava nesklad. Oba podatka ostaju dostupna pod **Vrijeme oporavka** i usporedba trajanja se izostavlja. Garminova ocjena spremnosti ostaje nepromijenjena.

## Privatni dohvat i izrada

`pnpm preview:garmin` pokreće `scripts/readiness_snapshot.py` i izrađuje samostalnu datoteku. Za dohvat je potrebna postojeća lokalna Garmin Connect sesija. U tri upita obuhvaća se 90 dana uključujući tekući datum u Zagrebu. Pohranjuju se samo polja potrebna za prikaz. Identifikatori profila i uređaja, prijava i tokeni ne ulaze u izvoz. Neuspješan dohvat ne zamjenjuje postojeću snimku primjerima.

Nakon dohvata moguće je bez ponovne prijave izraditi i odvojeni probni build kartice naredbom `node scripts/build-readiness-preview.mjs --garmin --app`. Privatni podaci ulaze samo u izričito zatražene datoteke pod `tmp/`, uključujući `tmp/readiness-private.json` i `tmp/readiness-private-app/`. Ne objavljivati te datoteke. Probnu karticu testirati uz simulirane odgovore za ostatak aplikacije.

Pokreni `py -3.14 -m unittest discover -s tests -p test_readiness_snapshot.py` za provjeru dohvata, vremenskih oznaka i nepotpunih zapisa. U nastavku su zasebne upute za javno sigurne sintetičke primjere.

## V1 · sintetička proba

U probnoj verziji kartice **Trening & Load** prečac **Spremnost** otvara alat između Moje izvedbe i Opterećenja. Samostalna HTML datoteka koristi istu Svelte komponentu. Svi primjeri su izmišljeni. Datumi u alatu pripadaju primjeru i ne prate odabrani dan aplikacije.

## Što probati

- Na 16. prosinca odaberi Buđenje (82), Nakon trčanja (38) i Navečer (56). Prati ocjenu, akutno opterećenje i preostalo vrijeme oporavka. Svaki od šest redaka otvara objašnjenje.
- Na 9. prosinca ujutro oporavak je završen. Na 12. prosinca njegovo trajanje nije poznato. Taj dan ima samo popodnevno očitanje, pa graf zadržava prazninu. Prosjek 63 obuhvaća 13 jutara.
- Gumb **Zadnje očitanje** vraća 16. prosinca u 19:45.

## Kako Garmin opisuje rezultat

[Garminov priručnik](https://www8.garmin.com/manuals/webhelp/GUID-A315BE5B-E191-4238-9712-D9C368997ADB/HR-HR/GUID-C21BE0C8-A08E-4DA1-B6C6-2E0E2DDDB372.html) definira pet zona.

| Ocjena | Razina u alatu | Boja |
| --- | --- | --- |
| 1–24 | Loša | Crvena |
| 25–49 | Niska | Narančasta |
| 50–74 | Umjerena | Zelena |
| 75–94 | Visoka | Plava |
| 95–100 | Potpuna | Ljubičasta |

[Garmin Technology](https://www.garmin.com/ar-AE/garmin-technology/running-science/physiological-measurements/training-readiness/) ističe ocjenu posljednje noći i preostalo vrijeme oporavka nakon aktivnosti. Ostali čimbenici su HRV status u odnosu na osobni raspon, akutno opterećenje, povijest sna kroz tri noći i stres u budnom stanju kroz tri dana. Točne težine i formula nisu navedene. Alat čita zadane ocjene i računa samo njihov jutarnji prosjek. Promjene pojedinih čimbenika ne mogu se pretvoriti u bodove na temelju tih primjera.

[Garmin Connect podrška](https://support.garmin.com/en-IN/?faq=Gc9fLgVllX6K8Kv8kT6X96) razlikuje osvježavanje na satu od detalja u aplikaciji. Detalji se osvježavaju nakon sinkronizacije za buđenje, snimljenu aktivnost ili promjenu razine. Za prošle dane Connect prikazuje jutarnju ocjenu. Proba dodatno daje više očitanja za pojedine dane radi usporedbe. Trend prati isključivo buđenje.

## Ponovna izrada i provjera

Iz korijena radne kopije uz instalirane ovisnosti, Node 24 i Playwright Chromium pokreni sljedeće naredbe.

```powershell
pnpm preview:readiness
node --test tests/readiness.test.mjs
pnpm check
pnpm exec vite build --mode readiness --outDir ../tmp/readiness-app
```

Otvori `tmp/Training-Readiness.html` izravno u pregledniku. Sadrži cijeli prikaz bez poslužitelja, prijave i mrežnih resursa. Za provjeru integracije u cijeloj aplikaciji koristi izdvojeni probni build iz `tmp/readiness-app`, simulirane odgovore iz `tests/e2e/fixtures.ts` i sidro `#training-readiness`. Redovni build koristi produkcijski API i izostavlja ogledne podatke.

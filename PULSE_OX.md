# Pulse Ox Acclimation · V1.2

## Zaštita alata pri redizajnu

**Razvoj je pauziran.** Samo izvorni Codex razgovor `01a27e59-d394-7721-8ac1-90409a193b6e` smije mijenjati kod, izgled i ponašanje Pulse Oxa. Ako ne možeš potvrditi da radiš u tom razgovoru, vrijedi samo dopuštenje za premještanje.

- Pri redizajnu taba Trening & Load smiješ premjestiti cijelu sekciju s pripadajućim komentarom i njezinu navigacijsku stavku. Pravilo prati alat i na novoj lokaciji. Sačuvaj `#pulse-ox-acclimation`, `#pulse-ox-panel`, `#pulse-ox-root`, izravnu poveznicu i učitavanje na zahtjev.
- Očuvaj tekstove, kontrole, odabir datuma, filtre, osobnu analizu, mjerenja i simulaciju. Ne mijenjaj komponente u `frontend/src/pulseOx/`, izračune, dohvat podataka, `studio_analytics/pulse_ox.py`, implementaciju `/api/pulse-ox`, integracije, izvoz ili testove ponašanja. To vrijedi i za posredne promjene kroz zajedničke stilove i servise.
- Nakon premještanja provjeri otvaranje iz navigacije i izravnom poveznicom te prikaze **Osobna analiza** i **Mjerenja**. Ako premještanje zahtijeva zahvat unutar alata, ostavi ga na postojećem mjestu i prijavi nalaz za izvorni razgovor.

## Pojedinačni redizajn V1.2

U Trening & Load otvori Pulse Ox Acclimation ili izravno `#pulse-ox-acclimation`. Otvaranje pokreće dohvat `/api/pulse-ox` za datum Pregleda. Dok su kartica preglednika, Trening & Load i alat vidljivi, provjera se ponavlja svakih pet minuta. Nakon isteka tog roka povratak u alat pokreće provjeru. Pri privremenoj pogrešci prethodno dohvaćena analiza istog datuma dobiva oznaku starosti.

Osobna analiza i Mjerenja čuvaju odabire dok mijenjaš prikaze. Simulacija ima svoje postavke. Promjenom globalnog datuma prekida se prethodni dohvat i otvara osobni izvor za novi datum. Odabiri su privremeni, bez nove trajne pohrane.

Samo `profiles` puni birač dana u Mjerenjima. Satna mreža obuhvaća 23, 24 ili 25 sati po lokalnom vremenu. Prazan sat nije izmjerena nula. Pri jesenskoj promjeni sata CEST i CET razlikuju dva termina u 02:00. Stariji dio `analysis.earlier` sadrži noćne sate i broj uzoraka visine. Služi za spajanje večeri i jutra u Osobnoj analizi i ne daje cjelodnevnu pokrivenost. Visina se može prikazati i kad nema dnevnog prosjeka SpO₂.

## Osobna analiza

Datoteka `tmp/Pulse-Ox-Acclimation-V1.2.html` otvara osobnu analizu. Kartica Mjerenja zadržava zadnjih 28 dana i odvojenu simulaciju iz V1.1. Osobna analiza koristi isključivo stvarne zapise. Aplikacija i izvanmrežni pregled dijele isti izračun i komponente.

* Noć pripada datumu jutra i obuhvaća sate od 21 do 5 po vremenu Europe/Zagreb. Radi se o fiksnom vremenskom prozoru. Mjerenje u tom razdoblju ne potvrđuje da je korisnik spavao.
* Za svako satno očitanje SpO₂ tražimo barem pet uzoraka visine u istom satu. Visinu sata računamo istom metodom iz uzoraka za cijelu povijest. Satni prikaz V1.1 i dalje daje prednost Garminovoj gotovoj vrijednosti kad je dostavljena. Za starije datume u privatnu datoteku ulaze samo zapisi noćnih sati s prosjekom visine i brojem uzoraka.
* Uključujemo noći s najmanje četiri valjana sata i podacima s obje strane ponoći. Stroži filtar zahtijeva valjani par za svaki sat. Jesenski ponovljeni sat razdvajamo po oznaci zone. Svaka noć daje jedan prosjek SpO₂ i jedan medijan visine. Osobni raspon obuhvaća srednjih 50 % noćnih prosjeka. Usporedba pojedine noći zahtijeva barem 14 valjanih noći u prethodnih 28, bez same odabrane noći.
* Klizač dijeli noći prema noćnom medijanu visine. Početna granica je medijan tih visina zaokružen na 5 m. Svaka skupina treba barem pet noći za izračun razlike. Usporedba pri susjednim granicama pokazuje ovisnost zaključka o podjeli. Riječ je o opisnoj usporedbi bez procjene uzročnosti ili pouzdanosti na razini stotinke postotnog boda.
* [Garminova zasebna funkcija visinske aklimatizacije](https://support.garmin.com/en-HK/?faq=PQCtbgWxJ65nRatXoHCmy7) navodi 800 m. Studio tu visinu koristi samo kao orijentir za prikaz uzastopnih noći. Za opis promjene između prve dvije i zadnje dvije noći traže se najmanje četiri uzastopne noći iznad 800 m s rasponom medijana do 100 m. Ta su pravila odabir za ovaj prikaz. Nula iz Garminova zapisa bez uporabive procjene ne predstavlja izmjerenih 0 % prilagodbe. [Garmin navodi ograničenja mjerenja na zapešću](https://support.garmin.com/en-GB/?faq=o5GCOBW7RQ5JNSaLLDi6FA&tab=topics).

Za ponovnu izradu na konfiguriranom računalu upotrijebi sljedeće naredbe. Izvoz traži ranija razdoblja u blokovima po 28 dana do prvog praznog bloka ili ukupno 168 dana. Obje privremene datoteke `tmp/pulse-ox-analysis.json` i `tmp/pulse-ox-profiles.json` sadrže privatne podatke. Nakon izrade HTML radi bez njih.

```powershell
py -3.14 -m scripts.export_pulse_ox --analysis
node scripts/build-pulse-ox-preview.mjs --archive "putanja/do/garmin-dashboard.sqlite3" --analysis
node --test tests/pulse-ox-nights.test.mjs tests/pulse-ox-model.test.mjs
```

Alat se otvara kroz **Trening & Load → Pulse Ox** ili preko fragmenta `#pulse-ox-acclimation`. Isti prikaz u samostalnom HTML-u radi bez poslužitelja. Proba ne mijenja Garminove postavke ni plan treninga.

## Što dokumentira Garmin

[Priručnik za Descent G2](https://www8.garmin.com/manuals/webhelp/GUID-EA4C028F-6CC0-4957-9BB2-20B2E5DAE9CD/EN-US/GUID-5C95BFD3-F25A-4230-A970-C34ADBB89685.html) opisuje zadnje pojedinačno očitanje, satne prosjeke SpO₂ i profil nadmorske visine tijekom prethodna 24 sata te pregled zadnjih sedam dana. Dostupni načini mjerenja ovise o uređaju i postavkama. [Garminova podrška za Pulse Ox](https://support.garmin.com/en-US/?faq=SK2Y9a9aBp5D6n4sXmPBG7) objašnjava pojedinačna mjerenja, praćenje tijekom sna i cjelodnevno praćenje.

SpO₂ je procjena zasićenosti krvi kisikom. [Garminova procjena visinske aklimatizacije](https://www.garmin.com/en-CA/blog/outdoor/understanding-altitude-sickness-and-tracking-your-altitude-acclimation/) zasebno opisuje nadmorsku visinu na koju se tijelo prilagodilo. Sam graf SpO₂ i visine ne omogućuje izračun te vrijednosti. Nema medicinskog tumačenja, automatskih zona rizika ili promjene opterećenja.

## Izvori i izračuni

| Prikaz | Izvor i značenje |
| --- | --- |
| Moji podaci u aplikaciji | Postojeći odgovor za odabrani datum iz `analytics:dashboard`. `normalized.recoveryTrends[].daySpO2` dolazi iz `dailySummaries.pulseOx.avgValue`. `normalized.dailySummary.daySpO2` ima prednost za odabrani dan. `normalized.pulseOx` donosi satni profil odabranog dana ako je dostupan. Pri otvaranju panela `GET /api/pulse-ox?date=YYYY-MM-DD` dohvaća do šest blokova po 28 dana iz Connecta. Za zadnjih 28 dana vraća satne profile, za ranije datume samo noćne sate. Ako povijest nije dostupna, zadržava se prikaz dostupnih dnevnih podataka. |
| Satni profil u privatnoj V1.1 | Izbornik za 28 datuma, početno zadnji završeni dan. Odabir na višednevnom grafu otvara sate tog dana. Satni prosjeci SpO₂ dolaze iz Garmina. Uzorci visine mogu se pregledati za odabrani sat. |
| Privatni HTML | Kopija do 56 dana iz `health_observations` za `daySpO2` iz izvora `dailySummaries`. Zadnji raspoloživi dan zaključuje prikaz. Prethodnih 7 ili 28 dana služi usporedbi. Datoteka se sama ne osvježava. |
| Simulacija uspona | Zaseban izmišljeni primjer. 24 sata obuhvaćaju jedan cijeli ogledni dan. Od 24 satna intervala, 22 imaju SpO₂. Visina je dostupna i u dva intervala bez SpO₂. Prikaz od 7 ili 28 dana koristi dnevne prosjeke. |
| Prosjek i raspon | Svaki sat ili dan s valjanim prosjekom ima jednaku težinu. Prihvaćaju se brojevi veći od nule do uključivo 100 %. Raspon obuhvaća najmanji i najveći prosjek, bez popunjavanja rupa. |
| Promjena | Razlika prosjeka prikazanog i prethodnog jednako dugog razdoblja u postotnim bodovima. Prikazuje se kad oba imaju podatak za svaki dan. Za tekući dan prosjek se još može mijenjati. |

Prozor od 28 dana i usporedba razdoblja dodaci su Studija. Nije potvrđeno da Garmin Connect primjenjuje jednako ponderiranje. Noćni SpO₂, zdravstvena snimka, uspon tijekom aktivnosti i nadmorska visina rute nisu zamjene za odgovarajuće dnevne i satne zapise.

## Provjereni Garminovi izvori

* `wellness-service/wellness/daily/spo2acclimation/{date}` vraća `spO2HourlyAverages` sa stupcima `timestamp`, `spo2Level` i `monitoringEnvironmentLevel`. `monitoringEnvironmentValues` zasebno daje uzorke visine, najčešće svakih šest minuta. Stupci se čitaju po deskriptorima. Prazan SpO₂ ne poništava visinu. Polje `latestSpO2TimestampGMT` može pripadati idućem danu, pa izvan odabranog dana skrivamo to očitanje.
* Garmin Connect `get_acclimation_stats` za 28 dana daje `spo2HourlyAverageArray`, `monitoringEnvironmentValuesArray` i `spo2DailyAverageArray`. Dohvat tog raspona koristi lokalnu sesiju Connecta. Izvoz traži sedam dnevnih zapisa, a aplikacija koristi postojeći dnevni upit za odabrani dan. U provjerenom preklapanju satni SpO₂ i uzorci visine bili su identični. Ako se vrijednosti za isti trenutak razlikuju, izvoz se zaustavlja.
* Izravna satna visina ima prednost. Kad nedostaje, Studio računa srednju visinu iz dostupnih uzoraka tog sata. Dnevna visina u višednevnom grafu je sredina uzoraka tog dana. Na satnom grafu raspon visine dolazi iz pojedinačnih uzoraka. [Garminov opis grafa visine](https://www8.garmin.com/manuals/webhelp/GUID-8C2C402F-55AC-431F-9CF2-1442B89CE149/EN-GB/GUID-4D425925-D4EE-4C26-B974-5375D0670860.html) i [neovisna dokumentacija Garminovih jedinica](https://github.com/awronski/gconnect/blob/main/GARMIN_CONNECT_PROTOCOL.md) podupiru tumačenje u metrima. Provjerena je i sukladnost s Garminovim poljem `averageMonitoringEnvironmentAltitude`. Deskriptor sam ne navodi jedinicu.
* Vrijeme je Unix u milisekundama. Grupiranje koristi kalendarski dan Europe/Zagreb s 23, 24 ili 25 sati. Pri vraćanju sata oznake CET i CEST razlikuju ponovljeni sat. Današnji prikaz obuhvaća podatke do završetka Garminova odgovora. Datum u ovoj verziji predstavlja kalendarski dan, a sat na nekim modelima prikazuje klizna 24 sata.

## Lokalna izrada i provjera

Iz korijena projekta uz Node 24 i instalirane ovisnosti. Prva naredba izrađuje samo simulaciju. Druga čita eksplicitno zadanu SQLite bazu u načinu rada samo za čitanje.

```powershell
node scripts/build-pulse-ox-preview.mjs
node scripts/build-pulse-ox-preview.mjs --archive "putanja/do/garmin-dashboard.sqlite3"
# V1.1 zahtijeva konfiguriran Garmin API i aktivnu Garmin Connect sesiju za dohvat.
py -3.14 -m scripts.export_pulse_ox
node scripts/build-pulse-ox-preview.mjs --archive "putanja/do/garmin-dashboard.sqlite3" --profiles
py -3.14 -m unittest discover -s tests -p test_pulse_ox.py
node --test tests/pulse-ox-model.test.mjs
pnpm check
pnpm build
pnpm exec playwright test pulse-ox.spec.ts
```

Dijeliti se može `tmp/Pulse-Ox-Demo.html`. **Osobni HTML i privremeni JSON sadrže čitljive podatke o zdravlju** čak i kad je prikazana simulacija. `tmp/Pulse-Ox-Acclimation-V1.1.html` nakon izrade radi samostalno. Privremeni `tmp/pulse-ox-profiles.json` tada više nije potreban. Privatni izlazi ostaju izvan Gita.

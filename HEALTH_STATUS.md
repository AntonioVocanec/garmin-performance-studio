# Health Status V2 u kartici Trening & Load

## Zaštita pri redizajnu kartice Trening & Load

**Razvoj Health Statusa je pauziran.** Kod, izgled i ponašanje alata smiju se mijenjati isključivo u izvornom razgovoru za Health Status. Rad na grani `codex/health-status` sam po sebi ne daje to dopuštenje.

Drugi razgovori smiju samo premjestiti cijelu sekciju zajedno sa zaštitnom napomenom i pripadajuću stavku navigacije. Pri tome moraju sačuvati `#health-status`, `health-status-panel`, `health-status-root`, izravne poveznice i način otvaranja.

Zaštita obuhvaća komponente u `frontend/src/healthStatus/`, `garmin_health_status.py`, rutu `/api/health-status`, dohvat iz Garmina, osobne granice, odstupanja, grafove, simulaciju, osvježavanje, izvoz i testove alata. Vrijedi i za posredne izmjene kroz zajednički kod ili CSS. Ako premještanje zahtijeva promjenu ponašanja, ostavite alat na mjestu i uputite zahtjev u izvorni razgovor.

## Trening & Load → Health Status

Health Status koristi vlastiti omotač `.night-report`. Stilovi prikaza ostaju unutar njega, a graf i popis odstupanja imaju lokalne stilove. Za integraciju s Hill Scoreom provjeriti oba redoslijeda otvaranja i čitljivost svih pet naziva i vrijednosti na uskom zaslonu. U postojećoj kartici ostaju ista navigacija i zaštićeni identifikatori.

Datum označava jutro nakon spavanja. Izvor ne navodi točan sat noćnog mjerenja. Broj dostupnih mjerenja i broj usporedivih pokazatelja mogu se razlikovati. Prikaz ponavljanja za odabrani pokazatelj broji noći s odstupanjem u oba smjera među usporedivim noćima od početka dostupnog prozora do odabranog jutra uključivo. To ne podrazumijeva da su odstupanja uzastopna. Ako je dostupna samo jedna usporediva noć, alat to posebno navodi.

Odabir razdoblja od 7, 14 ili 28 noći mijenja prikaz grafa. Klizač se pojavljuje uz usporedivo mjerenje. Samo odjeljak simulacije uspoređuje novu vrijednost s osobnim granicama i prikazuje razliku prema izvorniku. Sažetak, graf, popis pokazatelja i povijest odstupanja koriste izvorne podatke. Za Pulse Ox razlika je u postotnim bodovima.

Poveznica `#health-status` otvara pregled 56 noći do datuma odabranog u aplikaciji. Moguće je birati noć, pokazatelj i razdoblje grafa te otvoriti svako odstupanje. Izbor unutar alata ne mijenja datum cijele aplikacije. Promjena datuma aplikacije otvara novo razdoblje. Simulacija se poništava pri promjeni noći, pokazatelja ili uspješnom osvježavanju podataka. Popis odstupanja prikazuje izvorne zapise.

Samo otvoreni alat na aktivnoj kartici i u vidljivom dokumentu automatski poziva `GET /api/health-status?date=YYYY-MM-DD`. Pri povratku provjerava je li vrijeme za novo čitanje. Nova provjera pokreće se i nakon povratka mreže. Gumb za osvježavanje traži najnoviji tjedan odmah, uz minimalni razmak prisilnih čitanja od 30 sekundi. Poslužitelj u memoriji čuva skupine od sedam dana, najnoviju pet minuta, starije šest sati. Grupira istovremene zahtjeve i poštuje Garminova ograničenja dohvata. Preglednik i servisni radnik ne spremaju API odgovor u trajnu predmemoriju.

Ako je izvor privremeno nedostupan, alat označava posljednje dostupne podatke i pokušava ponovno. Istek sesije uklanja zapise alata iz predmemorije i traži obnovu lokalne sesije. Alat nikad ne popunjava nedostajuća mjerenja oglednim podacima. Izračun percentila u nastavku odnosi se samo na odvojenu demonstraciju.

## Izvanmrežna proba

Za probu pokreni `pnpm preview:health` i otvori `build/Health-Status.html` izravno u pregledniku. Datoteka koristi 56 oglednih noći, radi bez poslužitelja i internetske veze i ne pristupa Garminovu računu.

## Što je Garmin potvrdio

[Garminova podrška](https://support.garmin.com/en-US/?faq=hCW4HgpoXc06XQol8EiYC6) opisuje usporedbu noćnih prosjeka s osobnim rasponima nakon približno tri do četiri tjedna mjerenja tijekom spavanja. Uspoređuju se puls, varijabilnost srčanog ritma (HRV), disanje, temperatura kože i zasićenost krvi kisikom (Pulse Ox). Pulse Ox zahtijeva uključeno mjerenje tijekom spavanja ili cijelog dana. [Temperatura kože](https://support.garmin.com/lt-LT/?faq=RDXq6E5Iaq9rD1l1kTObf6) prikazuje se kao odstupanje u °C, pa je i nula valjano mjerenje.

[Priručnik za sat](https://www8.garmin.com/manuals/webhelp/GUID-49EC93CF-DA3F-4514-817F-4098FC4A71AE/EN-US/GUID-6335963E-C254-4239-9450-A0212850F303.html) opisuje plave oznake unutar raspona i narančaste izvan njega. Odabirom pokazatelja vide se povijest i osobni raspon. Ti izvori ne objavljuju formulu za granice raspona.

## Kako Studio računa probni raspon

[Probni model](frontend/src/healthStatus/model.ts) za svaki pokazatelj zasebno uzima prethodnih 28 kalendarskih dana. Odabrana noć i kasniji datumi ne utječu na njezin raspon. Ista se noć broji jednom. Proturječna mjerenja istog pokazatelja iste noći izostavljaju se.

Od najmanje 21 valjane noći model računa 5. i 95. percentil. U uzlazno poredanom nizu od `n` mjerenja granice su na mjestima `ceil(0,05 × n)` i `ceil(0,95 × n)`, brojeći od jedan. Za 28 noći to su drugo i 27. mjerenje. Obje su granice uključene. To je lokalna procjena za demonstraciju i može se razlikovati od Garminova prikaza.

## Kriteriji provjere

- Otvoriti samostalni HTML bez mreže. Provjeriti promjenu noći i pokazatelja, pomicanje klizača i povrat početnih podataka nakon ponovnog učitavanja.
- Potvrditi da vrijednost, graf, tekstualni smjer odstupanja i sažetak ostaju usklađeni i pri upravljanju tipkovnicom te na uskom zaslonu.
- Razlikovati izostanak mjerenja od prikupljanja povijesti. Broj odstupanja odnositi samo na usporedive pokazatelje. Bez usporedivih pokazatelja izostaviti zaključak o rasponu. Alat nema dijagnostičku namjenu i ne propisuje trening.
- Pokrenuti `node --test tests/health-status-model.test.mjs` za rubne vrijednosti, datume, duplikate i nepotpunu povijest.

## Privatni izvoz iz Garmin Connecta

Naredba `py -3.14 scripts/garmin_health_preview.py` putem postojeće lokalne Garmin Connect sesije i klijenta 0.3.20 dohvaća posljednjih 56 datuma zaključno s današnjim datumom u Zagrebu. Za dohvat je potrebna mreža. Otvaranje datoteke `build/private/Health-Status-Garmin.html` radi bez mreže. Ponovni izvoz zamjenjuje datoteku. Ona sadržava osobne zdravstvene podatke u nešifriranom obliku i isključena je iz Gita. Standardna izrada aplikacije i ogledna proba ne učitavaju tu datoteku.

Provjeren je izravan upit [healthStatusSummary](https://github.com/cyberjunky/python-garminconnect/blob/master/docs/graphql_operations.md) putem metode `query_garmin_graphql`. Za svaku noć čuvaju se izvorna vrijednost, donja i gornja granica, status i ukupan broj odstupanja. Temperatura se koristi samo u °C. Kad nedostaje mjerenje, dostupne se granice čuvaju. Prazan zapis razlikuje se od zapisa s nula odstupanja. Izvoz se prekida ako se datumi, statusi ili broj odstupanja ne slažu s podacima. Lokalni percentili primjenjuju se samo u oglednoj probi. Klizač u privatnom prikazu privremeno uspoređuje odabranu vrijednost s Garminovim granicama i ne mijenja popis stvarnih odstupanja.

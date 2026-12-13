# Zajednički pregled oporavka

U [Pregledu V1.1](PREGLED_V1.md) razlikuju se vrijeme dohvata izvora i sat zadnjeg uzorka. Procjena gubitka znojem nema utjecaja na izračun oporavka.

Metoda `daily-recovery-context-v1` čita jednu transakcijsku snimku lokalne arhive na izričito otvaranje odjeljka. Dostupna je u Pregledu uz doprinose oporavku i u Laboratoriju uz osobnu bazu. GET /api/analytics/recovery-context prihvaća završni lokalni datum end i 14 ili 28 dana. Povijest je kronološka, a zadnji datum uključen. Odabir pojedinog datuma u rezultatu koristi isti odgovor.

## Datum i izvor

Ključ je Garminov kalendarski datum iz postojeće normalizacije. Kalendar su civilni dani Europe/Zagreb. Noćni HRV koristi lastNightAvg iz hrv, dnevni puls u mirovanju heartRate.restingValue iz dailySummaries, a zbroj trajanja sna normalizirani totalSeconds iz sleepHistory. Vrijednost za noć pripada datumu koji je izvor dodijelio toj noći. Početak sna može biti prethodne večeri. Sažetak u SQLiteu ne sadrži sat početka ili završetka noći pa se dodjela datuma svake pojedine noći ne može neovisno rekonstruirati. Dnevni RHR nema zajamčeni jutarnji sat ni poznato vrijeme konačne objave. Naknadna sinkronizacija može korigirati zapis.

Primarni ključ mjerenja je datum i metrika. UPSERT čuva najnovije valjano dohvaćeno mjerenje. Revizijski identifikator dobavljača i povijest prijašnjih vrijednosti nisu dostupni. Povijesni izračun koristi trenutno arhiviranu reviziju za taj datum. Datumi iz budućnosti ne sudjeluju u referenci. fetchedAt označava dohvat mjerenja, attemptedAt posljednji evidentirani pokušaj izvora za taj datum. Nova čitanja razlikuju djelomične i neuspjele odgovore. Stariji status failed može označavati oba slučaja. Nezabilježeni pokušaji ostaju nepoznati. Stara vrijednost iz cachea ne osvježava datum mjerenja. Prema postojećem pravilu zdravstvene arhive svježina uspješnog pokušaja traje 300 s za danas i 24 h za povijest. Istek dopušta daljnju uporabu spremljenog valjanog mjerenja.

## Račun i ugovor

Svaki red ima tri kanonska rezultata reference, njihove izvore i stanje sinkronizacije, broj aktualnih mjerenja, broj dostupnih referenci te broj istodobno usporedivih metrika. Funkcija baseline.reference primjenjuje prior28-median-q7-v1 na prethodnih 28 lokalnih datuma zasebno za svaki datum i metriku. Potrebno je sedam različitih valjanih dana. IQR obuhvaća Q1 do Q3 uključivo. Smjer prema medijanu proizlazi iz potpisanog odstupanja. Broj usporedivih metrika izražava pokrivenost.

Sažetak broji dostupna mjerenja i reference, dane ispod, unutar i iznad IQR-a, nedostupne usporedbe i završni niz istog položaja. Zajednički obrazac traži HRV strogo ispod Q1 i puls u mirovanju strogo iznad Q3. Dodatni obrazac traži i san strogo ispod Q1. Svaki ima vlastiti nazivnik dokumentiranih dana. Nedostajući podatak prekida niz. Niz je ograničen početkom prikazanog razdoblja.

Kontekst svakog reda dolazi iz prethodnog završenog dana. Dnevni zbroj koristi postojeći daily_loads i izuzima saunu. Bez potpune arhive ili svih pojedinačnih opterećenja zbroj je nedostupan. Potpuno dokumentiran dan bez treninga daje nulu. RPE pripada aktivnosti, umor datumu dnevnika. Vrijeme izmjene zapisa ne određuje vrijeme osjećaja. Postojeći Sleep Debt, Acute Load i posljednji Body Battery uzorak ostaju u zasebnim doprinosima. Ova verzija prikazuje jedan prethodni dan. Višednevni zbrojevi opterećenja nisu uključeni.

Povijest koristi šest ograničenih SELECT upita bez mrežnog dohvata, POST /health/fetch ili čitanja FIT datoteka. Prethodnih 28 dana za reference čita se zajedno s traženim danima. Odgovor ovisi o lokalnoj pokrivenosti i može se razlikovati od živog prikaza kad taj prikaz ima drugi izvor ili dodatno mjerenje. Jednaki ulazi daju istu osobnu referencu.

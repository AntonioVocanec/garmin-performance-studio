# Današnji trening

Kartica Runna u [Pregledu V1.1](PREGLED_V1.md) uspoređuje cilj i povezanu izvedbu. Izvještaj opisan niže ostaje dostupan kroz **Više → Izvještaj o treningu**. Gubitak znojem ne mijenja intenzitet treninga.

## Plan i osvrt na odabrani dan

Aktualni Pregled šalje `workoutReview: true`. Pregled šalje i `runnaOnly: true`. Vrsta treninga dolazi iz jednoznačnog naslova jednog Runna termina na odabrani datum. Svi termini prikazuju se pojedinačno. Odluka koristi plan i dostupna mjerenja. Odrađene aktivnosti prikazuju se zasebno prema identifikatoru aktivnosti i lokalnom datumu.

Ocjene sa sata čitaju se iz Garminova sažetka aktivnosti. Polje `directWorkoutRpe` u deseticama daje težinu od 0 do 10. Vrijednosti osjećaja 0, 25, 50, 75 i 100 odgovaraju oznakama od „Vrlo slabo” do „Vrlo snažno”. Arhiva čuva posljednje poznate ocjene i ručnu dopunu. Kada je Garminova ocjena dostupna, prikaz navodi Garmin kao izvor. Osvrt ostaje uz aktivnost i nakon ponoći.

## Pravila verzije adaptive-training-support-v1 za prethodne klijente

Pravila su zapisana prije evaluacije arhive. Prvo primjenjivo pravilo daje status. Ostale nedostupne izvore korisnik i dalje vidi.

| Prioritet | Uvjet | Ishod |
|---|---|---|
| 1 | Datum prije ili nakon današnjeg lokalnog datuma | Retrospektivni pregled spremljenih revizija ili plan budućeg dana. Nema procjene aktualnog stanja. |
| 2 | Korisnik za danas prijavljuje novu bol ili simptome bolesti | Dodatna procjena ima prednost čak i uz sva mjerenja unutar IQR-a. |
| 3 | Izričita namjera odmora | Planirani odmor. |
| 4 | Izričito prijavljen izražen umor | Razmotriti odmor ili lakšu i kraću aktivnost. |
| 5 | Usporediv i svjež današnji HRV ispod Q1 i RHR iznad Q3 | Dodatna procjena. Za tempo, intervale ili dužinu razmotriti konzervativniju alternativu. |
| 6 | Nedostaje barem jedna od tri aktualne, usklađene i svježe usporedbe ili potpuni prethodni dnevni load | Nedovoljno aktualnih podataka. |
| 7 | Nema aktualnog subjektivnog unosa | Zatražiti korisnikovu procjenu osjećaja. |
| 8 | Nema potvrđene namjere ili danas viđenog datiranog plana | Odabrati namjeru. |
| 9 | Ostalo | Dostupan kontekst za korisničku odluku. |

Kriteriji potpunosti su proizvodna pravila prikaza. Nijedan ishod ne odobrava zahtjevan trening. Zdravstvene reference dolaze iz daily-recovery-context-v1 i prior28-median-q7-v1. Aktualni par zahtijeva valjano današnje mjerenje, referencu i uspješan dohvat unutar postojećeg roka svježine. Raniji valjani zapisi i zadnji pokušaj ostaju vidljivi. Višednevni niz obuhvaća do sedam završno uzastopnih dokumentiranih datuma. Dnevni RHR nema potvrđeni sat konačne objave.

Zbrojevi opterećenja obuhvaćaju završene lokalne datume. Potpuni ukupni load zahtijeva potpunu arhivu i load svih aktivnosti u svakom danu. Potvrđena prazna lista ima nulu. RPE pripada odrađenoj aktivnosti. Datum unosa dnevnog umora i vrijeme zadnjeg uređivanja dostupni su zasebno. Vrijeme nastanka osjećaja ostaje nepoznato. Arhivirani Runna događaji sadrže naslov, datum, udaljenost i raspon trajanja. Iz naslova se ne izvodi intenzitet. Posljednje viđenje daje korisniku mogućnost provjeriti stariji plan.

Trenutačni opis osjećaja i namjera automatski se spremaju u zajedničku SQLite bazu za izabrani datum, s izvornim vremenom potvrde osjećaja. Tako se jedno mjerenje ne upisuje dvaput u dnevnik. Bol ili bolest korisnik prijavljuje izričito. Numerička ljestvica umora nema potvrđeno preslikavanje na simptome. Migracija 20 dodaje tablicu za dnevne odabire. Pri otvaranju datuma postojeći odabiri iz preglednika prenose se samo za polja koja još nemaju zapis u bazi. Arhivirana prehrana prethodnog dana (recorded-intake-v1), RPE, Garminovi pokazatelji i izričito odabrano polazno trčanje daju opisni kontekst. To vrijedi i kad su dostupne skupne usporedbe nutrition-recovery-performance-v1. Odluka se računa na poslužitelju iz lokalnih podataka. Osvježavanje odjeljka ponovno čita trenutačnu snimku.

## Kako koristiti aplikaciju

1. Na Pregledu odaberi datum i otvori **Današnji trening**. Provjeri datum i posljednje viđenje plana. Ako plan nedostaje ili si promijenio namjeru, odaberi vrstu treninga.
2. Za danas odaberi stvaran osjećaj. Pregledaj izvor, starost i pokrivenost mjerenja. Odluka o intenzitetu i trajanju ostaje tvoja.
3. Provjeri prethodna 1, 3 i 7 dana. RPE zabilježi nakon svake aktivnosti. Za trajni zapis koristi dnevnik umora. Za prehranu realiziraj konzumirane porcije i označi dovršen dan tek kad su svi unosi evidentirani.
4. U povijesti usporedivih trčanja možeš izabrati polazno trčanje za kontekst. U Laboratoriju pogledaj pojedinačne datume i reference. Redovito usklađuj aktivnosti i zdravstvene podatke uobičajenim putem.
5. Kod pakiranih namirnica evidentiraj podatke deklaracije, njezinu osnovu, vlakna i masu porcije. Kod podataka iz USDA izvora sačuvaj definiciju ukupnih ugljikohidrata i vlakna. Promjena deklaracije pripada novoj datiranoj verziji.

## Funkcije kroz 14 faza

| Faza | Korisnički rezultat |
|---|---|
| 1 | HRV, RHR i san prema prethodnih 28 dana (prior28-median-q7-v1). |
| 2 | Objašnjive referentne aktivnosti za tempo i puls (prior7-run-match-v1). |
| 3 | Kvaliteta grafova (chart-quality-v1), zajednička vremenska potpora i ograničenja izvora. |
| 4 | Izričit izbor 7 ili 28 dana (prior28-run-match-v1) i lokalna provjera FIT-a. |
| 5 | Opis dviju polovica cijelog treninga (whole-session-speed-hr-v1). |
| 6 | Ručni odabir vremenskog raspona (selected-range-speed-hr-v1). |
| 7 | Prijedlog dijela ujednačene brzine (steady-speed-window-v1). |
| 8 | Stvarne točke povijesti s jednim polazištem (anchored-run-history-v1). |
| 9 | Izričita opisna usporedba trake uz nepoznate uvjete (prior7-treadmill-recorded-v1, prior28-treadmill-recorded-v1, anchored84-treadmill-recorded-v1). |
| 10 | Dva razdoblja od 42 dana i promjene zabilježene izvedbe (anchored-performance-change-v1). |
| 11 | Uparene promjene dinamike po metrici (anchored-running-dynamics-change-v1). |
| 12 | Zajednički pregled mjerenja po datumu (daily-recovery-context-v1). |
| 13 | Evidentirana prehrana D−1 uz oporavak i izvedbu D (nutrition-recovery-performance-v1). |
| 14 | Namjera, osjećaj, dostupni podaci i mogućnosti u odjeljku Današnji trening. |

Nakon aktivacije slijedi razdoblje normalnog korištenja. Za procjenu korisnosti potrebno je prospektivno bilježiti što je bilo dostupno pri odluci i što je korisniku pomoglo. Naknadne revizije i HRV idućeg dana tome nisu dovoljne.

## Inventar izvora i audit potpunosti

Garmin Training Status, Acute Load, Sleep Debt i Body Battery imaju vlastite prikaze. U ovoj reviziji nije pronađen zaseban datirani ugovor za Garmin Training Readiness. Odrađene aktivnosti, planirane Runna stavke i korisnička namjera imaju vlastite izvore. Uvoz Runna plana bilježi prvo i posljednje viđenje. Starija arhivirana stavka sama ne potvrđuje aktualnost plana.

Na konzistentnoj lokalnoj snimci za 11. prosinca 2025. – 10. prosinca 2026. (365 datuma) dostupna je usporedba HRV-a u 118, RHR-a u 123 i sna u 235 dana. Sve tri zajedno postoje u 118 dana. Potpuni prethodni zbrojevi opterećenja postoje za 363/365 jednodnevnih, 357/365 trodnevnih i 345/365 sedmodnevnih prozora. Runna arhiva pokriva 38 datuma s planom. Na 0 datuma postoji dnevnički umor, a prethodni dan aktivnosti s RPE-om postoji u 1 slučaju. Točni povijesni jutarnji podaci ostaju nepoznati.

Prehrana prethodnog dana ima 12 dana s unosom, 5 potvrđenih dnevnika i 3 dana zajedničke pokrivenosti s oporavkom i poznatim opterećenjem. Postoje tri vrste usporedbe: kcal → HRV, usporedivi ugljikohidrati → trajanje sna i proteini → RHR. Audit 13. faze evaluirao je te tri vrste u svakom od tri prozora (28, 90 i 365 dana), ukupno devet evaluacija. Audit 14. faze evaluirao je jedan prozor od 365 dana. U tom prikazu dostupno je 0 od 3 usporedbe. Od 42 problematična unosa nijednom ne nedostaje količina ugljikohidrata. U 37 je nepoznata osnova (15 USDA Branded, 9 Survey, 13 bez USDA zapisa). U preostalih 5 USDA Foundation unosa nedostaju vlakna potrebna za pretvorbu. Vlakna nedostaju u 19 od 42 unosa ukupno. Nijedan od 42 nije označen kao procjena fotografije ili AI-ja. Nazivi, verzije i popis pojedinačnih korekcija za provjeru dostupni su samo u lokalnom privatnom izvještaju.

Za sljedeće unose osnova ugljikohidrata mora biti potvrđena za konkretan proizvod ili podatak. Sama oznaka Branded ili Survey ne razrješava izvorni zapis. Za Foundation potrebno je pronaći dokumentiranu količinu vlakana na istoj osnovi. Izmjena povijesnih vrijednosti nema potporu u ovom auditu.

Za hitna stanja u Hrvatskoj primjenjuju se upute [Hitne medicinske službe](https://gov.hr/hr/194-hitna-medicinska-sluzba/1186).

## Svježina prikaza i potvrda osjećaja

U odjeljku vrijeme izračuna i potvrda osjećaja prikazuju se u Europe/Zagreb. Potvrda vrijedi četiri sata od izričitog odabira ili ponovne potvrde, neovisno o ponovnom otvaranju Pregleda. To je proizvodno pravilo za dulji prekid korištenja. Ranije prijavljena bol, bolest ili izražen umor ostaju razlog za oprez i kada treba obnoviti potvrdu. Vrijeme nastanka simptoma ostaje nepoznato.

Za današnju usporedbu potrebno je valjano mjerenje iz posljednjih pet minuta uz odgovarajući uspješan dohvat iste vrijednosti. Noviji odgovor izvora koji izostavlja mjerenje ne obnavlja njegovu svježinu. Lokalno čitanje ponovno računa odluku nad arhivom. Gumb „Osvježi podatke” pokreće postojeće koordinirano osvježavanje izvora.

# Trening & Load V3

V3 prenosi raspored iz osobne probe V2.1 u aplikaciju. Početni prikaz je [Opterećenje](http://127.0.0.1:8787/#training-load). Podaci se čitaju iz aktivne instalacije. Probni poslužitelj i izvoz privatnih podataka nisu potrebni.

## Kako pronaći alat

Na većem ekranu izbornik je lijevo. Gumb **Proširi prikaz** privremeno oslobađa prostor za alat. Na širini do 1040 px svi su alati dostupni preko **Više**. Svaki alat ima svoju izravnu poveznicu. Promjena alata zadržava odabrani dan, a zaštićeni alati zadržavaju vlastite odabire.

| Grupa | Alat i poveznica | Glavni zadatak |
| --- | --- | --- |
| Trening | Opterećenje · `#training-load` | Provjeri status, zbrojeve, omjere, volumen, zone i formu. Odaberi 7, 28 ili 90 dana te preuzmi CSV za seriju. |
| Trening | Plan · `#performance-plan` | Pronađi Runna trening, pregledaj raspored tjedna, ritam i arhivsku usporedbu plana s izvedbom. |
| Trening | Oprema · `#gear-overview` | Pronađi aktivnu ili umirovljenu opremu i njezinu kilometražu. |
| Izvedba | Aktivnosti · `#activity-details` | Pronađi konkretan zapis među sportovima, otvori detalje i unesi ocjenu napora (RPE). |
| Izvedba | Analiza trčanja · `#run-analysis` | Istraži jedno trčanje, njegove dionice i uvjete te usporedi zajedničke dijelove rute. |
| Izvedba | Running Economy · `#running-economy` | Istraži izmjerenu ekonomičnost trčanja. |
| Izvedba | Hill Score · `#hill-score` | Razloži rezultat na usponima i pregledaj pojedine uspone. |
| Izvedba | Moja izvedba · `#my-performance` | Pronađi osobne obrasce i promjene izvedbe u usporedivim uvjetima. |
| Izvedba | Usporedbe · `#running-comparison` | Odaberi dva do pet trčanja, usporedi ukupna mjerenja i prouči povijest uz polazno trčanje. |
| Izvedba | Trendovi · `#training-trends` | Prati dugoročni razvoj i u tjednom osvrtu usporedi trening s umorom isti i sljedeći dan. |
| Oporavak | Spremnost · `#training-readiness` | Provjeri Garminovu procjenu spremnosti, odabrano očitanje i odnos prema planu. |
| Oporavak | Health Status · `#health-status` | Pregledaj noćne pokazatelje prema osobnim granicama. |
| Oporavak | Pulse Ox · `#pulse-ox-acclimation` | Istraži zasićenost kisikom, visinu i aklimatizaciju. |

### Granice funkcija

- Pregled V1 ostaje dnevni sažetak i mjesto ručne potvrde plana. Raspored u Planu koristi isti izvor. Sažetak otvara točno odabrani trening i kad su dva istog dana.
- Aktivnosti su mjesto upisa RPE-a. Tjedni osvrt upućuje na pripadnu aktivnost. Kroz Aktivnosti se jednom ulazi u Analizu, a zasebnom poveznicom u Usporedbe.
- Usporedba ukupnih rezultata i analiza istih dijelova rute imaju različite ulazne podatke i ishode. Upozorenje o neprovjerenoj ruti ostaje vidljivo kad rute nisu provjerene.
- Trendovi zadržavaju kratku karticu ekonomičnosti s poveznicom na potpuni alat. Zajednički pokazatelji i poveznice namjerno se pojavljuju u kontekstu. Ne pokreću drugu implementaciju za unos ili analizu.
- Zadržani su izvorni korijeni, zaštitne napomene, navigacija, dohvat i sadržaj svih šest zaštićenih alata. Dorade unutar njih pripadaju izvornim razgovorima.

## Podaci i provjere

`GET /api/analytics/training-log?day=YYYY-MM-DD` vraća odabrani dan i prethodna 364 kalendarska dana iz arhive aktivnosti, oznake potpunosti i dostupnu povijest akutnog opterećenja do 90 dana. Čita postojeći objavljeni skup mjerenja. Otvaranje zapisnika ne pokreće dohvat s Garmina. Odgovor ima `Cache-Control: private, no-store`. Nema nove pohrane ni migracije.

Grafovi i sažetak šalju `includeOlder=false` pa se starije aktivnosti ne čitaju. Plan i popis aktivnosti koriste zadani `includeOlder=true` i mogu dobiti `olderActivities`. Puni odgovor vrijedi i za graf. Pri prijelazu s grafa na popis učitava se puna arhiva. Na kraju prijestupne godine `calendarGoalStart=true` neovisno uključuje 1. siječnja za godišnji cilj bez promjene raspona grafa.

Ako veza s Garminom ne podržava povijest omjera (`contract_missing`), Training Load prikazuje ograničenje veze. To stanje ne potvrđuje pogrešan odabir primarnog uređaja.

- Potvrđeni dan bez treninga daje nulu. Nepotpuna arhiva ili nedostajuće mjerenje daje crticu i praznu vrijednost u CSV-u. Nedostajući kilometri i nedostajuće opterećenje vrednuju se odvojeno.
- Udaljenost sažetka broji trčanja. Zbroj opterećenja obuhvaća treninge. Sauna je dostupna kao aktivnost i izostavlja se iz treninga. Garminovo akutno mjerenje razlikuje se od zbroja opterećenja aktivnosti i od eksponencijalnih prosjeka u Trendovima.
- Za provjeru odaberi dva treninga istoga dana, otvori drugi iz Plana, pronađi ga u Aktivnostima i provjeri povratak nakon analize. U Usporedbama odaberi puls, otvori raniji trening i vrati se na isti redak. U Trendovima otvori Tjedni osvrt, prijeđi u Pregled i vrati se.
- Testovi u `tests/test_training_log.py` i `tests/e2e/training-load-v3.spec.ts` pokrivaju granice datuma, nepotpune dane, saunu, odabir alata, usporedbe i umor. Dva starija scenarija u zajedničkom `tests/e2e/analytics.spec.ts` još koriste navigaciju ranije verzije. V3 scenariji provjeravaju iste ishode kroz aktualni izbornik.
- Za novu izgradnju čuvati postojeću lokalnu komponentu `frontend/src/analytics/NutritionRecoveryComparison.svelte` prema manifestu. Ostaje izvan Gita. Privatne probe i izvozi također ostaju lokalni.

Rezultati izdanja čuvaju se uz manifest u `releases/GPS-20261217-training-load-v3-01/`.

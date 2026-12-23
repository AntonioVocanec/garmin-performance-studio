# Garmin Performance Studio – optimizacije R3
2026-12-23

## Odluke

Arhivirani detalji iz METODE_RAZVOJA.md. Pri održavanju provjeri trenutačnu implementaciju i zadrži odgovarajuće regresijske provjere.

## Izmjene

### 2026-12-23 | R3 | Pregled, Trening & Load, Prehrana, Laboratorij i PWA

Aktivirano GPS-20261223-perf-core-03, 23. 12. 2026. u 09:50 CET, Git 0ac02299. Nakon restarta potvrđeno 188 datoteka na obje adrese, tri datoteke backenda i nepromijenjen OpenAPI. Sintetička mjerenja prije i poslije obuhvatila su po 608 scenarija bez zabilježenih pogrešaka. Medijani ponovnog učitavanja (ms) za Pregled 233 → 218, Trening 206 → 207, Prehranu 193 → 196, Laboratorij 180 → 160. Dobitak nije jednak u svim prikazima.

Tijekom 30 minuta na početnom izdanju ovog nastavka odrađeno je 3.666 ciklusa. Završno izdanje prošlo je dodatnih 120 ciklusa uz kontrolirano čišćenje memorije. Stabilni brojevi DOM čvorova i slušatelja ne isključuju rast memorije. Pratiti zauzeće na duljim sesijama. Detalji u privatnom zapisu gps-astra-performance-optimization-20261223.

| ID i područje | Problem i primijenjena metoda | Dokaz i ograničenje |
| --- | --- | --- |
| B03, B04 – dnevnik | Potvrda upisa cijelog dana prekida zastarjelo obično čitanje istog dana. Prisilno osvježavanje i drugi dan ostaju neovisni. | frontend/src/lib/dailyNutritionCache.ts, tests/daily-cache-ack.test.mjs. Dva slučaja prethodno su ostavljala stari zahtjev aktivnim. |
| B04 – Laboratorij | Spremanje, ispravak i brisanje javljaju drugim karticama samo nasumičnu oznaku verzije. Aktivni uređivač zadržava nacrt, odgođeno čitanje čeka završetak uređivanja. Prvi pristup localStorage osigurava primanje događaja u testiranom WebKitu. | frontend/src/lib/api.ts i frontend/src/legacy/dashboard.ts, lab-remote-revision.spec.ts. Tri scenarija u tri preglednika. Uz isključenu lokalnu pohranu ostaje ručno osvježavanje. |
| B05, I04 – PWA | Neuspjelo dohvaćanje obvezne datoteke prekida pripremu paketa prije spremanja dijela resursa. HTML se mijenja nakon spremanja svih obveznih datoteka. | scripts/pwa/navigation-worker.js, pwa-shell-admission.test.mjs i pwa-bc-release-admission.spec.ts. Nema brisanja resursa otvorenih kartica. Test prve instalacije provjerava cijeli stvarni popis ovisnosti jer Vite može ugraditi ulazni kod u HTML. |
| C01–03 – Pregled | Plan budućeg dana u V1 preskače dohvat povijesti temperature kože. Sat koristi postojeći minutni događaj umjesto zasebnog intervala od 15 sekundi. | legacy/dashboard.ts, lib/dashboardDate.ts i overview/OverviewV1.svelte u frontend/src. Testovi overview-future-sources, overview-clock-minute i overview-optional-source pokrivaju prijelaze vremena, fokus i nepoznatu vrijednost uz ostale dostupne izvore. |
| D01–03 – Trening | Arhivski popis gradi se u Detaljima aktivnosti. Prazan tekst pretrage preskače normalizaciju svakog naziva. Dijele se formati brojeva, ponovni odabir aktivnog razdoblja čuva graf i tablicu. | frontend/src/training/navigation.js, summary.js i ui.js. Na 1.000 aktivnosti uklonjeno 12 skrivenih redaka i 1.000 nepotrebnih normalizacija. Zadržano osvježavanje po povratku zbog novih aktivnosti. Testovi training-performance-rendering i training-localized-number. |
| E01 – dnevnik | Izračun niza potvrđenih dana čita datume unatrag po indeksu i prekida na praznini izvan nužnog razdoblja. | nutrition/service.py, test_diary_streak_scan.py. Za 3.650 dana s prekidom medijan 12,25 → 8,50 ms. Za 30 dana nema uvjerljive vremenske uštede. |
| E02 – namirnice | Lokalni upit bez dodatnih filtara čita deklaracije spajanjem tablica u jednom SQL upitu. Čuvaju se poredak i provjera identiteta. | nutrition/providers/usda_local_store.py, test_local_search_query_count.py. Uklonjeno do 100 dodatnih čitanja za 100 rezultata. Brzina ovisi o upitu. |
| E03–04 – upisi i fotografije | Sačuvane transakcije i ključevi za ponovljene upise. Provjereni gubitak odgovora, prekid prije potvrde, paralelna uređivanja i otpuštanje pretpregleda. | Izolirani testovi e03 i e04, e-perf-photo-lifecycle.spec.ts. Bez stvarnog AI poziva. |
| F01 – Laboratorij | Izravno otvaranje ne čeka dnevni zahtjev. Nakon prikaza uspješno učitane arhive na mreži pokreće se uobičajeno čitanje istog dana za Pregled, ako je Laboratorij još vidljiv. Povratak iz dnevnika prikazuje završenu arhivu ili lokalni pokušaj oporavka. | frontend/src/startup.ts, main.ts i legacy/dashboard.ts. Odbijena je varijanta bez dnevnog čitanja jer je usporavala prvi prijelaz u Pregled. Na simuliranoj sporijoj vezi medijan tog prijelaza uz odgođeno čitanje pao je s 346,5 na 164,5 ms u Firefoxu i s 471 na 274 ms u WebKitu. Po četiri uzorka po varijanti. Testovi lab-independent-entry, startup-history-date-owner i laboratorij-deferred-dashboard. |
| F02 – Laboratorij | Filtriranje istog skupa ne obnavlja opcije, sažetak i usporedbe. Redci se grupiraju jednim prolazom. Nova arhiva obnavlja izračune. | frontend/src/legacy/dashboard.ts i lab-archive-filter-work.spec.ts. U probnoj verziji za 48 nalaza po pet stavki medijan filtriranja 25,85 → 20,55 ms, šest uzoraka po verziji. |
| F03 – analiza nalaza | Radnik dovršava vlastiti status i nakon prekida čekanja. Starija analiza ne prepisuje status novije. Nema automatskog spremanja ni ponovnog slanja. | app.py, test_blood_lab_reports.py, lab-analysis-navigation-recovery.spec.ts. Dva reproducirana kvara u sintetičkoj obradi. |
| I01–03 – mreža | Odgovor dnevnog Pregleda s neispravnim poljem normalized odbija se prije pohrane. Valjani sljedeći odgovor može se odmah učitati. | frontend/src/lib/api.ts i tests/dashboard-network.test.mjs. Od 22 provjere prvo 18 uspješnih, potom 22. Uključuje 429, 5xx, prekinuto tijelo i oporavak bez automatskog ponavljanja upisa. |

## Provjere

Brojevi mjerenja i rezultati pojedinih provjera navedeni su uz izdanje i u tablici.

## Otvoreno

Nastaviti praćenje memorije na uređaju.

## Izvori

METODE_RAZVOJA.md i izvorne datoteke navedene uz pripadajući redak tablice.

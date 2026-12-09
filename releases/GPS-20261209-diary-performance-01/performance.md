# Dnevnik prehrane · provjera izdanja od 9. prosinca 2026.

Aktivan kod je `d36fcc712b0a1a7bd0926ef397bbaf0c1d567c08`, a usporedna verzija `60c72122fddb0644be7afdac2f204a20d86b288d`. Izdanje je **GPS-20261209-diary-performance-01**.

| Zadatak | Status | Ishod |
| --- | --- | --- |
| 1. Glavna nit | PARTIAL | Utvrđen i uklonjen nepotreban početni raspored skrivenog dashboarda u dnevniku. Na sporom CPU-u još postoje dugi zadaci. |
| 2. Predmemorija | PASS | Dnevnik i energija imaju ključ po datumu, profil jedan globalni ključ. Test u dva otvorena taba potvrđuje promjenu i broji zahtjeve. |
| 3. Vanjski servis | PASS | Dnevnik radi i nakon prekida Garminove veze. Pri odgovoru unutar vremenskog budžeta prikazuje treninge zajedno s dnevnikom. |
| 4. Susjedni datumi | PASS | Proveden eksperiment. Lokalni prefetch nije ubrzao medijan prelaska na sljedeći datum. |
| 5. Mjerenje | PASS | 20 ponavljanja svake kombinacije prikaza i interakcije, 20 po stanju vanjskog servisa. |
| 6. Regresija | PASS | Izolirani testovi, Chromium, Firefox, build, typecheck te SQLite integritet i strani ključevi. Mobilni prikaz je emuliran. |
| 7. Produkcija | PASS | Aktivni port i Tailscale poslužuju svih 56 očekivanih datoteka. Oba preglednika otvorila su tri datuma u produkciji. |

## Glavna nit

U početnom desktop traceu najduži zadatak trajao je 138,364 ms. Unutar njega `Layout` je trajao 115,231 ms nad 1.951 elementom, `UpdateLayoutTree` 19,750 ms, `PrePaint` 1,549 ms i `Paint` 0,442 ms. U tom zadatku nije zabilježeno dugotrajno izvršavanje JavaScripta ili prikupljanje otpada. Glavni uzrok bio je izračun geometrije elemenata svih sekcija dok ih je startup zaslon skrivao s `visibility:hidden`. U početnom HTML-u aplikacija sada isključuje cijelo to podstablo iz rasporeda dok se izravno otvara dnevnik. Ostale početne poveznice zadržavaju postojeći postupak fokusiranja i pomicanja. Test tih poveznica otkrio je problem prve, šire verzije pravila.

U zasebnom desktop traceu aktiviranog builda najduži renderer zadatak trajao je 52,147 ms, uključujući 44,94 ms layouta.

Ponavljanja daju bolje uporište za ocjenu ranijeg porasta s 130 na 135 ms odnosno sa 120 na 124 ms. Raspodjele dviju skupina uključuju takvu varijaciju, a izmjena značajno smanjuje medijan potrebnog rada. Trace je potvrdio jedan dominantan veliki layout. Ponavljajuće čitanje i pisanje geometrije nije utvrđeno kao njegov uzrok.

## Mjerenja

Vrijednosti u tablicama su **p50 / p95 / maksimum** u milisekundama. Benchmark navigacije ponovljen je nad konačnim distribuiranim buildom. Matrica kvarova i pokus susjednih datuma izvedeni su na kandidatu s istom implementacijom dohvata; konačni build ima i zaštitu obnove fotografije tijekom istodobnog osvježavanja.

| Metrika | Prije | Poslije |
| --- | ---: | ---: |
| Otvaranje, desktop | 539 / 562 / 665 | 452 / 477 / 587 |
| Prvi posjet datumu, desktop | 241 / 251 / 252 | 242 / 251 / 255 |
| Brzi odabir dva datuma, desktop | 239 / 252 / 252 | 239 / 253 / 254 |
| Povratak, desktop | 43 / 54 / 59 | 36 / 42 / 44 |
| Potvrda dana, desktop | 184 / 225 / 241 | 167 / 216 / 217 |
| CPU pri otvaranju, desktop | 298 / 316 / 333 | 202 / 207 / 209 |
| Layout pri otvaranju, desktop | 124 / 132 / 134 | 45 / 48 / 50 |
| TBT pri otvaranju, desktop | 89 / 98 / 107 | 0 / 0 / 1 |
| Najdulji prijavljeni dugi zadatak, desktop | 139 / 148 / 157 | 0 / 0 / 51 |
| Otvaranje, mobilni prikaz | 520 / 545 / 596 | 419 / 439 / 450 |
| Layout pri otvaranju, mobilni prikaz | 117 / 129 / 148 | 41 / 49 / 49 |
| Otvaranje, mobilni CPU ×4 | 1631 / 1811 / 1854 | 1136 / 1159 / 1160 |
| TBT pri otvaranju, mobilni CPU ×4 | 178 / 224 / 228 | 316 / 338 / 340 |
| Otvaranje, sporija mreža | 1104 / 1274 / 1289 | 1086 / 1119 / 1126 |
| Povratak, sporija mreža | 136 / 148 / 155 | 28 / 34 / 35 |

Na usporenom CPU-u početni prikaz i ukupni layout ubrzani su, ali su se dugi zadaci zgusnuli u razdoblju pripreme prikaza. U zasebnom ponavljanju s 20 uzoraka medijan TBT-a porastao je s 221 na 398 ms. U dodatnom cjelovitom CPU traceu najveći renderer zadatak smanjen je s 863 na 317 ms, od čega je layout zauzeo 717 odnosno 267 ms. Ti tragovi i TBT opisuju različite aspekte blokiranja. Cilj od 50 ms po zadatku na slabijem uređaju nije postignut. Izmjena ne odgađa kalorije ili dnevnik radi postizanja tog praga.

| Simulirani Garmin | Do upotrebljivog dnevnika prije | Poslije | Kalorije treninga poslije |
| --- | ---: | ---: | --- |
| 500 ms | 572 / 601 / 610 | 583 / 664 / 672 | Dostupne |
| 1000 ms | 1062 / 1077 / 1078 | 1092 / 1174 / 1180 | Dostupne |
| 3000 ms | 3063 / 3091 / 3093 | 1274 / 1335 / 1361 | Označene kao nedostupne |
| 5000 ms | 5062 / 5135 / 5148 | 1271 / 1305 / 1307 | Označene kao nedostupne |
| 10000 ms | 10062 / 10099 / 10120 | 1268 / 1299 / 1315 | Označene kao nedostupne |
| timeout | 12054 / 12114 / 12115 | 1264 / 1279 / 1294 | Označene kao nedostupne |
| HTTP 503 | 108 / 253 / 293 | 93 / 169 / 180 | Označene kao nedostupne |
| offline | 110 / 138 / 225 | 84 / 146 / 163 | Označene kao nedostupne |

`benchmark.csv` sadrži p50, p95 i maksimum za svaki scenarij, uključujući broj poziva, trajanje mrežnog intervala, CPU, layout, broj dugih zadataka, najduži opaženi zadatak, TBT, pomak rasporeda i udio izbjegnutih čitanja. Medijan koristi srednja dva uzorka, a p95 koristi devetnaesti od dvadeset poredanih uzoraka. Interval mreže počinje prvim zahtjevom i završava posljednjim opaženim dovršenim odgovorom.

U Chromiumu svaki novi kontekst prolazi početno otvaranje, prvi posjet datumu, brzu uzastopnu promjenu dvaju datuma, povratak i zatvaranje ili ponovno otvaranje dnevnika. Zadnja radnja koristi stvarni klik i stvarnu mutaciju izolirane SQLite baze. Vrijeme do upotrebljivosti uključuje čekanje na prikaz akcije za ručak i završetak zauzetog stanja. Maketa Garminova energetskog endpointa kasni 200 ms. Mobilni profil je širok 390 px, desktop 1440 px, usporeni CPU koristi faktor 4, a sporija mreža latenciju 80 ms, preuzimanje 750 kB/s i slanje 250 kB/s. Simulirani Garminov odgovor ne prolazi kroz pravi internet.

CPU je CDP TaskDuration. Broj dugih zadataka i TBT temelje se na PerformanceObserveru za vrijeme promatrane interakcije. Nula u maxTask znači da nema prijavljenog zadatka od najmanje 50 ms. Cjeloviti renderer trace može obuhvatiti i iscrtavanje koje taj API ne prijavi. Udio izbjegnutih čitanja uspoređuje opažene GET pozive s tri logička čitanja po datumu. Za brzu promjenu referenca je šest čitanja. Time su vidljivi i učinci ponovne uporabe rezultata mutacije.

U konačnom buildu desktop medijan CPU vremena iznosi 202 ms uz orijentacijski cilj 200 ms. Pri prvom posjetu datumu p95 od 251 ms uključuje simuliranih 200 ms odgovora izvora.

Na prvom posjetu datumu s praznom predmemorijom aplikacija privremeno zamijeni sadržaj dnevnika prikazom učitavanja. U sintetičkoj navigaciji zabilježen je pomak rasporeda iako se nakon toga svi podaci prikažu zajedno. Programski odabir datuma nema oznaku nedavne fizičke interakcije. Taj broj nije terensko mjerenje korisničkog CLS-a. Na posjećenom datumu moguće je odmah vratiti cijelu karticu.

## Predmemorija i oporavak

Jedna mapa od najviše 65 zapisa služi čitanju dnevnika, energije i profila. Dnevnik i energija vrijede 60 sekundi, a profil 300 sekundi. Ključ profila obuhvaća opće postavke; povijesni datum i ciljevi toga dana pripadaju dnevniku. Parovi energije i dnevnika vrijede samo za odgovarajući datum. Istovjetno aktivno čitanje dijeli obećanje. Istekli zapisi, nedostupna energija i nepotpuni automatski kalorijski ciljevi ponovno se dohvaćaju. Kad je važeći podatak dostupan, prethodno otvoreni datum vraća se iz memorije.

Spremanje, izmjena i poništenje unosa poništavaju pogođeni datum. U odgovoru starijeg formata kojem nedostaje datum poništavaju se dnevnici u predmemoriji. Potvrda dana koristi cjeloviti dnevnik iz odgovora poslužitelja ako u međuvremenu nije zabilježena druga promjena. Promjene profila poništavaju profil i izvedene dnevnike. Drugi tab prima samo ključ promjene i, ako je otvorio taj dan, ponovno ga učitava. Promjena datuma prekida zastarjeli zahtjev. Kontrola identiteta zapisa, datuma i verzije prikaza sprječava upis starijeg odgovora preko novijeg.

Vremenski budžet za dnevnu energiju je 1,2 s. Istek daje jasno stanje nedostupnosti. Stvarna nula ostaje važeća vrijednost. Izračun još neriješenoga Garminova kalorijskog cilja čeka do 1 s, a najviše četiri takva poziva mogu ostati u obradi. Završeni odgovor može popuniti postojeći Garminov cache izvora od 300 s. Povijesni dani tako prihvaćaju i naknadne sinkronizacije. Interaktivno otvaranje budućeg dana ne traži buduće aktivnosti.

U eksperimentu prethodnog dohvata lokalnog dnevnika medijan promjene datuma bio je **257 ms** uz prefetch i **251 ms** u kontroli (20 + 20). Prefetch je dodao čitanja dnevnika, a na kritičnom putu ostao je Garmin. U produkciji korisnikov odabir datuma pokreće dohvat. Zasebna mjerenja izvornog adaptera sa simuliranim transportom dala su 2 vanjska čitanja pri hladnom dohvatu, 0 pri toplom i 2 pri izričitom osvježavanju, u svih 20 ponavljanja po scenariju u obje verzije.

## Regresija i aktivacija

- Python je prošao 185 testova. Chromium je prošao 91 odabrani test, Firefox 9. Svelte provjera javila je 0 pogrešaka i 0 upozorenja. Izrađen je produkcijski build.
- Provjereni su oporavak od greške, zakašnjeli zahtjevi, prava nula, dan bez treninga te upis, izmjena, ponovno učitavanje i brisanje obroka u prošlosti, danas i u budućnosti. Provjera fotografija uključila je EXIF orijentaciju, neispravnu sliku, grešku pri zamjeni, očuvanje prethodne slike i zatvaranje tipkom Escape.
- Provjerena su 132 izvorna ulaza kandidata prema radnom stablu. Nakon restarta svi SHA-256 sažeci 56 frontend datoteka podudaraju se preko loopbacka i Tailscalea. Oba health endpointa su uspješna. Produkcijska SQLite baza i prethodna sigurnosna kopija prošle su provjeru integriteta i stranih ključeva na shemi 17.
- Produkcijski pregled koristio je Chromium i Firefox na širinama 390 i 1440 px. Otvoreni su današnji, prošli i budući datum, unos za ručak, zatvaranje modala i ponovno učitavanje odabranog datuma. U sva četiri slučaja povratak na raniji datum imao je 0 dodatnih nutricijskih zahtjeva. Nije bilo pogrešaka konzole, neuspjelih HTTP statusa ni novih grešaka u provjerenom dijelu poslužiteljskog loga. Testne mutacije izvedene su u izdvojenoj bazi.
- Prvo otvaranje stvarnog dashboarda u tim pojedinačnim produkcijskim provjerama trajalo je od 284 do 3.042 ms. Produkcijski dohvat energije uz izričito osvježavanje i raspoložive treninge trajao je 522,7 ms, a ponovljeno čitanje 29,6 ms. To su trajanja cijelog HTTP zahtjeva uključujući backend, uz po jedan uzorak. U produkciji nisu napravljeni plaćeni AI pozivi.
- Izmijenjeni dijelovi aplikacije su početni HTML, NutritionShell, nutritionApi, dailyNutritionCache, MealPhotoDialog te backend rute i servis prehrane. Testovi i upute za ponavljanje mjerenja nalaze se u direktoriju tests/performance.

## Povrat na prethodno izdanje

Lokalna kopija `backups/GPS-20261209-diary-performance-01/` sadržava `archive.sqlite3`, prethodni posluženi frontend u `previous-live-dist/`, prethodne verzije `nutrition/routes.py` i `nutrition/service.py` te njihove podatke o izdanju u `previous.json` (frontend i izvorni commit). Za povrat operater provjerava identitet postojećeg procesa na 127.0.0.1:8787, zaustavlja taj proces, zamjenjuje frontend i dvije Python datoteke ovim kopijama te ponovo pokreće zakazani zadatak **Garmin Performance Studio**. Zatim provjerava /api/health i sažetke prethodnog frontenda. Verzija sheme je ista, pa povrat aplikacijskog koda koristi aktualnu bazu i čuva naknadne unose. Povrat nije bio potreban niti je izvođen nad produkcijom.

[Manifest izdanja](release-manifest.json) · [Produkcijska provjera](local-activation.json) · [Potpuna mjerenja](benchmark.csv)

# Analiza trčanja V2 · GPS-20261217-run-analysis-v2-01

17. prosinca 2026. · DEPLOYED & VERIFIED · `8517e245ce062395030ecbf5d6b39e9a50c9addc`

[Priručnik](../../RUN_ANALYSIS_V2.md) · [Manifest](release-manifest.json) · [Provjere](verification.json) · [Prethodno izdanje](../GPS-20261217-pulse-ox-layout-01/ACTIVATION.md)

Osnova je `95a267cdafdb1c7999e356c8c57c77c7eb21f547`. Prije prijenosa potvrđeni su implementacija Pulse Oxa `a62f664c1bbeff69343f7109f4e7018c8daf936a`, aktivacijski commit i svih 60 aktualnih otisaka ranijih pet alata. Dvije novije putanje Pulse Oxa preuzete su iz zadnjeg manifesta. Zajednički Trening & Load V2.1 ostaje izdvojen. Za buduću integraciju koristiti ovaj commit i zapis aktivacije na masteru. Od 35 datoteka pregledane isporuke 33 imaju isti sadržaj. RunJourney i run-purpose.spec.ts sadrže popravak i provjeru fokusa. Uključiti i četiri backend modula, dva dodatna testa i priručnik iz popisa ispod. Postojeći lokalni sloj NutritionRecoveryComparison ostao je izvan Gita.

## Potvrđeni nalazi

- Izolirana offline kopija nema pristup izvornim uzorcima. Sama arhiva sažetaka nije dovoljna za proizvoljne granice. Zasebno je na produkciji potvrđen uspješan dohvat sažetka, HTTP 404 pri čitanju detalja i `sectionMissing` na obje rute. Nakon izmjene u SectionReaderu potvrđena su oba rezultata preko prijavljene Connect sesije. Neuspješan sažetak, pogrešan identitet, ograničenje i nedostatna pokrivenost ne proizvode izmišljene vrijednosti.
- Sintetička rupa neposredno prije ili poslije točnog reza rušila je potpuno izmjeren kilometar. Poslije popravka dobiva se očekivanih 300 s/km u regresijskom testu. Rupa unutar dionice i dalje se računa. Neovisnih rubnih provjera prošlo je 12/15 prije i 15/15 poslije. Formule i pragovi ostaju isti.
- D49 je ranije prvim Enterom uništavao fokusiranu tipku. Ista tipka sada zadržava fokus i drugi Enter vraća na početak. D37, D41, D50, D56, F18, F19 i F20 provjereni su na konačnom paketu. U starijoj provjeri sna očekivana oznaka sada uključuje i datum i isto trajanje.
- Neovisna referenca obrađuje izvorne uzorke, trajanja, djelomične intervale, prekide i geometriju. Puls je ponderiran samo vremenom s mjerenjem. Tolerancija prije provjere iznosila je 0,000001 za sirove rezultate i točno podudaranje nakon zaokruživanja. Provjereno je 11 stvarnih tragova, uključujući lagana trčanja, dužine, tempo, progresiju, intervale i trčanja s usponom. Četiri traga imaju zaustavljanja, dva pauzu sata. Nije potvrđen poseban brdski trening. Nepotpun puls i nedostupan cijeli trag provjereni su sintetički.
- U 110 raspona uključena su prva dva kilometra, proizvoljna sredina, odmaknut početak, kraj između uzoraka, prva i zadnja četvrtina, srednja polovica te zadnji puni i nepotpuni kilometar. Za 109 postoji brojčani rezultat. Jedna završnica ima manje od potrebnih 95 % vremenske pokrivenosti. Dodatno su provjereni 118 punih kilometara i 11 cijelih tragova. Prošlo je po 5.355 provjera s udaljenošću kataloga i izvornog sažetka, uz razlike završne udaljenosti manje od centimetra. Najveća sirova pogreška za puls i tempo iznosila je 5,69 × 10⁻¹⁴ ili manje. Prikazano odstupanje bilo je 0 bpm i 0 s/km.
- Zasebna provjera obje FastAPI rute s izvornim odgovorima na izdvojenoj bazi i prikaza u Chromiumu ima 261 provjeru, od čega 252 s brojkama. Devet završnica kraćih od 200 m ostaje prazno prema ugovoru grafikona. Provjereni su svi kilometri, četvrtina i osam odabira u cijelim metrima po trčanju. Ovi rasponi preklapaju se s prvom provjerom i ne zbrajaju se s njom.

## QA i aktivacija

- Python 908/908, Node 43/43 nakon izgradnje potrebnih sintetičkih pregleda, Svelte bez pogrešaka i upozorenja. Dvije kontrolirane izgradnje s četiri Rayon dretve daju jednakih 189 datoteka.
- Chromium za šest alata 174/174, analytics 12/12, Pregled 13/13 na izdvojenoj bazi. Firefox i WebKit za Pulse Ox i run-purpose 98/98. Novi izvorni test provjerava širinu sažetka i jedinice u jednom retku, uključujući 768 px. Dodatni izbor 54 uspješna, tri ranije neuspješne provjere sna, jedna preskočena zbog uvjeta za izdvojenu bazu i naknadno izvršena u seriji Pregleda. Širi pokušaj na zamijenjenoj izgradnji prekinut je prije završetka. Od 33 ciljano ponovljena slučaja 30 pada i na prethodnom paketu i na kandidatu u starijim testovima Pregleda, navigacije, grafikona i sna. Dodatni pad zbog oznake sna u Analizi razriješen je provjerom punog teksta s datumom.
- WebKit s aktivnim radnikom i simuliranim odgovorima Prehrane prolazi 4/6 na oba paketa. Uz blokiran radnik prolazi 6/6 na oba. Stvarni izolirani odgovori recepata i analitike uz aktivan radnik prolaze.
- QA1 je proveo neovisne izračune i 812 sintetičkih provjera. QA2 je potvrdio 123 provjere izvoza i obnove, 72 provjere Pulse Oxa i pet zadanih prijelaza na tri širine u tri preglednika. Prvo 22/24, potom oba izdvojena slučaja uz čekanje učitavanja. WebKit na oba paketa povremeno pomiče redak aktivnosti i prekida zahtjev pri brzoj navigaciji. Uzrok povremenog upozorenja ResizeObserver u Pulse Oxu nije potvrđen.
- QA3 ima 18/18 scenarija, 135 provjera širine i 27 tipkovničkih povrataka. QA4 je potvrdio manifeste, API i prijelaz PWA na novi paket i natrag u tri preglednika. Fizički uređaji i samostalni čitač zaslona nisu testirani.
- Kontrolirani restart bio je potreban za backend. Statički resursi prethode atomskoj zamjeni HTML-a. Na lokalnom pristupu pri 1366 px i privatnom HTTPS-u pri 390 px potvrđeno je svih 189 datoteka, 52 prethodna resursa, zdravlje, svih šest alata, Pregled, Prehrana, Laboratorij, osvježavanje i predmemorija. Stvarno trčanje odgovara po ID-ju, datumu, svim kilometrima, završnoj četvrtini i vlastitoj dionici. Nema JS ili HTTP pogrešaka u provjerenim produkcijskim tokovima. OpenAPI je isti, 161 putanja i 187 operacija. Pri aktivaciji nepromijenjene su 53/53 tablice. Nakon navigacije osvježeno je sedam tablica izvora i pokrivenosti navedenih u rezultatima. SQLite 21 prolazi provjeru integriteta i stranih ključeva.

## Sigurnosni povrat

Lokalni direktorij `backups/GPS-20261217-run-analysis-v2-01/` sadrži prije i poslije provjerene pakete, prethodne izvore, lokalni sloj i otiske. Prije povrata potvrditi aktivno izdanje, izostanak novijih promjena i SHA-256 za deliver.py i restart.ps1 iz manifesta. Iz glavne kopije pokrenuti samo za povrat ove aktivacije.

```powershell
py -3.14 -B backups/GPS-20261217-run-analysis-v2-01/deliver.py rollback
```

Vraćaju se prethodni HTML i četiri modula te se ponovno pokreće provjereni poslužitelj. Zadržani resursi omogućuju rad otvorenim klijentima. Provjeravaju se prethodni paket, OpenAPI i integritet baze. Baza se ne vraća iz stare snimke. Povrat mijenja radne kopije četiri modula i zadržava Git povijest. Trajno usklađivanje izvora nakon takvog povrata zahtijeva zaseban pregled i odobrenje. Povrat nije bio potreban.

## Datoteke implementacije

| Promjena | Putanja |
|---|---|
| Dodano | `RUN_ANALYSIS_V2.md` |
| Izmijenjeno | `frontend/src/analytics/NutritionPatterns.svelte` |
| Izmijenjeno | `frontend/src/analytics/RunAnalysis.svelte` |
| Izmijenjeno | `frontend/src/analytics/RunConclusion.svelte` |
| Izmijenjeno | `frontend/src/analytics/RunConditions.svelte` |
| Izmijenjeno | `frontend/src/analytics/RunContext.svelte` |
| Izmijenjeno | `frontend/src/analytics/RunDayContrast.svelte` |
| Izmijenjeno | `frontend/src/analytics/RunDiagnostics.svelte` |
| Dodano | `frontend/src/analytics/RunEnergyBalance.svelte` |
| Izmijenjeno | `frontend/src/analytics/RunEvidence.svelte` |
| Izmijenjeno | `frontend/src/analytics/RunFactors.svelte` |
| Izmijenjeno | `frontend/src/analytics/RunFatigue.svelte` |
| Izmijenjeno | `frontend/src/analytics/RunFeedback.svelte` |
| Dodano | `frontend/src/analytics/RunHeader.svelte` |
| Izmijenjeno | `frontend/src/analytics/RunIntakePairs.svelte` |
| Izmijenjeno | `frontend/src/analytics/RunInterpretation.svelte` |
| Izmijenjeno | `frontend/src/analytics/RunIntervalVerdict.svelte` |
| Izmijenjeno | `frontend/src/analytics/RunIsolatedDays.svelte` |
| Izmijenjeno | `frontend/src/analytics/RunJourney.svelte` |
| Izmijenjeno | `frontend/src/analytics/RunLocal.svelte` |
| Izmijenjeno | `frontend/src/analytics/RunMass.svelte` |
| Izmijenjeno | `frontend/src/analytics/RunMonitor.svelte` |
| Izmijenjeno | `frontend/src/analytics/RunPersonalQuestions.svelte` |
| Izmijenjeno | `frontend/src/analytics/RunRepeats.svelte` |
| Izmijenjeno | `frontend/src/analytics/RunRetrospective.svelte` |
| Izmijenjeno | `frontend/src/analytics/RunSeriesHistory.svelte` |
| Izmijenjeno | `frontend/src/analytics/run-analysis.css` |
| Izmijenjeno | `frontend/src/lib/runMonitor.svelte.ts` |
| Izmijenjeno | `frontend/src/lib/trainingFuel.ts` |
| Dodano | `preview/run-analysis/seed.py` |
| Izmijenjeno | `studio_analytics/routes.py` |
| Izmijenjeno | `studio_analytics/run_section_sources.py` |
| Izmijenjeno | `studio_analytics/run_sections.py` |
| Izmijenjeno | `studio_analytics/run_track.py` |
| Izmijenjeno | `tests/e2e/analytics.spec.ts` |
| Izmijenjeno | `tests/e2e/run-conditions.spec.ts` |
| Izmijenjeno | `tests/e2e/run-mass.spec.ts` |
| Izmijenjeno | `tests/e2e/run-outlook.spec.ts` |
| Izmijenjeno | `tests/e2e/run-purpose.spec.ts` |
| Izmijenjeno | `tests/e2e/run-questions.spec.ts` |
| Dodano | `tests/test_run_interpretation.py` |
| Izmijenjeno | `tests/test_run_sections.py` |

Evidenciju čine izmijenjeni `RELEASES.md` i tri nove datoteke u `releases/GPS-20261217-run-analysis-v2-01/` koje se zovu `ACTIVATION.md`, `release-manifest.json` i `verification.json`. Nema uklonjenih datoteka. Razvoj je ponovno pauziran uz zaštitu izvornog razgovora.

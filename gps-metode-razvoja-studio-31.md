# Garmin Performance Studio – metode od 31. prosinca
2026-12-31

### 2026-12-31 | AI recepti, Analiza, ikona i dnevnik

- AiRecipeChat i nutrition/ai_chat.py vežu razgovore na potvrđene prijedloge. Dvije nove tablice čuvaju veze s pregledima i odabrane preferencije. Prije slanja bira se kontekst i provjerava revizija. Provjereni nastavak na drugom uređaju, sukob, prekid mreže i migracija na kopiji. Ugovor je u `AI_RECEPTI.md`. Pri obnovi kartice položaj se vraća jednom kad razgovor bude spreman. Fokus se premješta na zadnji odgovor samo pri izboru iz Povijesti.
- Detail čuva visinu karte. Basemap zadržava podlogu iste aktivnosti pri prekidu i nudi ponovni pokušaj. RunPager daje tri načina listanja i izravan odabir. Pregled zadržava pokazatelje i prečace. run-insights.spec.ts provjerava prekid, oporavak, promjenu trčanja, dodir i tipkovnicu.
- Četiri ikone nastaju iz public/icons/garmin-studio.svg. Provjereni nadogradnja, rad bez veze i povrat nakon svake djelomične zamjene datoteka.
- U WebKitu se dnevnik vraćao na početak usred klika. dashboardViews i styles.css zadržavaju položaj gumba „Dodaj unos”, „Detalji unosa” i postavki. nutrition-quick-log i nutrition-planned-day simuliraju ponovni skok do sidra prije otpuštanja.
- Na datum planiranog obroka app.py i nutrition/service.py koriste verziju plana i postojeće transakcije. test_nutrition_day_rollover.py provjerava manjak bez minusa, ispravak, poništavanje, istodobnu potvrdu i nastavak nakon prekida. Pripremljeni obrok skida samo gotove porcije. Za sva jela ignoreDiaryStockShortages upravlja upozorenjem, detaljima i najavom čitaču. Manjak ne sprečava potvrdu. MCP nije mijenjan.
- Aktivirano 1. 1. 2027. kao GPS-20261231-ai-recipes-01. Ciklus 29 prošao je 2014/2014 i po 492 prikaza prije i poslije objave. Fizički mobitel i pravi AI poziv nisu provjereni. Pojedinosti u gps-ai-recepti-razgovori-20261231.### 2026-12-31 | Studio P2
- Analiza trčanja učitava osnovni popis prije zahtjevnih filtara. Samo brojači potpune provjere ostaju u memoriji procesa. Potpis provjerava opseg, aktivnost, datoteke i profil. Usporediti sva polja prethodnog i novog odgovora, zatim provjeriti ponovnu izradu nakon promjene izvora. Izmjena druge aktivnosti ili nastavak dnevnog sažetka više ne ponavljaju dohvat uvjeta.
- Otvoreni alati provjeravaju oznaku promjene nakon dovršenog ciklusa i čuvaju korisnikove unose. U testu promijeniti izvor dok stari odgovor još putuje, pa zasebno provjeriti naknadni Recovery Time. Dodatni izvori u REVISION_ONLY ne prijavljuju interes za novi dohvat. Nema izmjene ritma, ograničenja ni prioriteta radnika.
- Obje teme koriste lokalni DM Sans, zasebne boje i zajedničku hijerarhiju. Provjeriti promjenu teme uz aktivan graf i kartu te dodir na izravnoj poveznici u mobilnom WebKitu. Poslije zadnjeg čistog ciklusa ponoviti snimanje svih odredišta uz provjere mrežnih odgovora, teksta i kontrasta. Usporediti slike i potvrditi stvarne interakcije u pregledniku.
- GPS-20261231-studio-p2-01 aktiviran nakon 1 067 provjera. U GPS-20261231-run-meals-01 dashboardViews.ts umeće panele prije oznake ili na kraj ako je nema. Provjereno u obje teme na obje adrese. APP_SHELL.md, studio-theme.spec.ts i gps-run-analysis-cleanup-20261230.

### 2026-12-31 | Dohvat novog trčanja
- GPS-20261231-run-meals-01. mcp_activity_refresh učitava katalog i nedostajuće podatke jednog trčanja u jednom poslu. Potvrditi račun, izvor i rezervaciju pri nastavku. gps_private čuva red. local_mcp_refresh, mcp_refresh_jobs i mcp_endurance koriste 4 s za potvrđeno pojedinačno čitanje, 30 s za složeno. RefreshIndicator i toolFreshness osvježavaju aktivnost prije završetka ciklusa.
- Istih 14 probnih poslova 182 → 91 s, trčanje s GPS-om 8 → 1 prolaz. Uz sintetičke odgovore oko 20 s. Provjereni pogrešan račun i odbijanje. test_mcp_run_ready, test_mcp_refresh_pacing, run-insights.spec.ts, RUN_ANALYSIS_V2.md.

- garmin_mcp_source ponavlja samo zamjenu zapisa nakon kratke blokade na Windowsu. Trajna blokada čuva zaštitu. test_mcp_source_guard.
- mcp_activity_details uz ponovljen početak i 1–2 s bez uzorka traži potpun niz 1 Hz i jednake zbrojeve. Vrijeme sesije ne dodaje uzorke. test_mcp13_activity_fit. mcp13-ui-revisions.spec.ts čeka stvaran broj uzoraka prije odabira.
- run_duel i run_similarity koriste izvorne dionice. Usporediti oba smjera i uz sam vjetar. Grafovi odvajaju prosjek i uzorke. Puls navodi izvor zona ili razlog izostanka. dashboardViews i training.css čuvaju odabir od prelaska pokazivača do klika i vidljivost nakon Taba. run-conditions.spec.ts i run-conditions-fixture.ts.

### 2026-12-31 | Prethodni obroci
- PreviousMeals, nutrition/models.py i service.py skaliraju izvorne kalorije. Odabir i izostavljeni ID-jevi jednom pokrivaju obrok. Samo odabrano mijenja zalihe. test_eaten_recipe_repeat i nutrition-quick-log.spec.ts provjeravaju povijest, zalihe, izračun i ponovljeni zahtjev. Ukupno 1720 provjera bez grešaka i 492 kombinacije prikaza. gps-prethodni-obroci-20261231.

## Izvori

Izvorne provjere i zapisi izdanja navedeni uz svako poboljšanje u METODE_RAZVOJA.md.

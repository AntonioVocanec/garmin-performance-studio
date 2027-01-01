# Prvo povezivanje i uvoz povijesti preko Garmin MCP-a

**Status 1. siječnja 2027.** Ovo je plan za novu instalaciju. U izdanju sa Snom još nema čarobnjaka za prvi uvoz. Ova provjera nije otvorila novu sesiju s Garminom. Popis se temelji na odobrenim čitanjima u [garmin_mcp_source.py](garmin_mcp_source.py) i njihovim potrošačima u Studiju.

## Što korisnik treba vidjeti

Pri prvom otvaranju ponudi **Poveži Garmin** i **Nastavi bez povezivanja**. Kasnije postupak ostaje dostupan u Moj profil → Izvori podataka → Garmin. Na zaslonu prikaži je li klijent povezan, vrijeme zadnje uspješne obnove, koji alati imaju dovoljno podataka i što nedostaje.

1. **Provjeri instalaciju.** Na računalu provjeri izvršnu datoteku, lokalnu prijavu, podržanu verziju i dostupne alate. Prijava se obavlja lokalno. Ne traži Garmin Personal API ključ, lozinku, kopiranje tokena ni putanju do izvršnog programa preko mobilnog preglednika. Ako klijent nedostaje, ponudi upute za postavljanje na računalu.
2. **Potvrdi račun.** Provjeri identitet kroz postojeći MCP i jednoznačan datirani dnevni sažetak. Prikaži dovoljno podataka za prepoznavanje računa samo vlasniku. Za novo povezivanje korisnik izričito potvrđuje odabrani račun i praznu bazu. Drugi račun, neusklađen signal ili zatečena nevezana baza s podacima zaustavljaju postupak bez prepisivanja.
3. **Odaberi opseg.** Predloži svu dostupnu povijest. Ponudi i uži raspon. Razlikuj povijest aktivnosti od dnevnih zdravstvenih podataka. Najstarija aktivnost ne dokazuje prvi dan nošenja sata. Prikaži raspon utvrđen za pojedini izvor, procjenu broja čitanja i posebne izbore za osjetljive podatke poput GPS putanja i EKG-a. Ne počinji prijenos prije potvrde.
4. **Prikaži prve rezultate.** Najprije učitaj postavke, danas, jučer i posljednje aktivnosti. Zatim dovrši zadnjih sedam i 28 dana za Pregled, oporavak i usporedbe. Osiguraj prethodni dan za početak raspona potrošnje. Nastavi prema starijim datumima u ograničenim blokovima. Novi trening i aktualni dan i dalje imaju prednost.
5. **Omogući prekid i nastavak.** Pokaži broj provjerenih dana, aktivnosti i detalja. Razlikuj spremljeno, djelomično, potvrđeno bez zapisa, nepodržano, čeka i neuspjelo. Ponudi Pauziraj, Nastavi i Dopuni samo nedostajuće. Prekid zadržava provjerene zapise. Pri ponovnom otvaranju nastavi samo unutar već potvrđenog računa i opsega.
6. **Prikaži rezultat po alatu.** Za San odvoji trajanje i ocjenu od grafa faza. Za Analizu trčanja odvoji sažetak, dionice, FIT, GPS i vremenske uvjete. Završetak provjere svih datuma nije obećanje da za svaki postoji mjerenje. Ako Garmin nema putanju ili faze sna, ne popunjavaj ih procjenom.

## Što postoji i što treba nadograditi

- [Poslužitelj](app.py) u načinu rada Studija koristi lokalni MCP i privatnu arhivu. [Učitavanje konfiguracije](server.py) još prepoznaje stare nazive ključeva radi drugih načina rada. U Studiju izostanak odgovora MCP-a ne otvara izravni Personal API. [Primjer konfiguracije](.env.example) traži putanju do instaliranog klijenta. Tajna prijave ostaje lokalna.
- **Prva zapreka na praznom računalu** je provjera vlasnika. [Postojeći postupak](studio_analytics/period_archive_retention.py) za pripremu arhive traži potvrđeni Hill zapis. Poslužitelj provjerava vlasnika prema lokalnoj bazi i snimci istog računa. [Redovna provjera](garmin_mcp_source.py) za tu namjenu očekuje već postavljenu vezu. Dodati eksplicitan lokalni korak za prvi profil i dnevni sažetak bez uvjeta da novi korisnik mora imati Hill Score. Vezu mora provjeravati i redovni čitač nakon restarta. Ne prihvaćati prvi proizvoljan odgovor niti oslabiti zaštitu postojeće baze.
- **Druga zapreka** je dostupnost proširenja. Instalacija običnog klijenta sama ne daje sva čitanja s prefiksom `get_studio_`. Provjeriti da se na čistom računalu može pripremiti kompatibilni lokalni pokretač, da ugovori odgovaraju instaliranoj verziji i da se smije distribuirati svaka ovisnost. Prikazati djelomičnu podršku i kako je dopuniti. Ne kopirati privatni konfiguracijski direktorij postojećeg korisnika.
- [Redovni poslovi](studio_analytics/mcp_refresh_jobs.py) obnavljaju aktualne podatke, a [obnova rupa](studio_analytics/mcp_history_recovery.py) pokriva ograničene izvore i horizont od 365 dana. [Povijest trčanja](studio_analytics/full_run_archive.py) ima svoje granice i stanje nastavka. Jednokratni uvoz mora ostati zaseban i koristiti postojeće čitače, provjere, ograničenja poziva i lokalne pohrane. Ne širiti redovan desetominutni ciklus na cijelu povijest.

## Koja čitanja može ponuditi Studio

Osnovna dopuštena čitanja obuhvaćaju 26 naziva. Proširenje za trenažno opterećenje dodaje jedan, a potpuni ugovor Studija još 17. To je najviše 44 dopuštenih naziva. Stvarne mogućnosti treba utvrditi iz popisa alata aktivne sesije, njihove verzije i valjanog odgovora za korisnikov uređaj. Popis nije broj potrebnih poziva. Neka čitanja nude samo trenutačno stanje.

| Područje | Osnovni klijent | Lokalno proširenje i ograničenja |
| --- | --- | --- |
| Račun i prijenos | `get_user_profile`, `get_userprofile_settings`, `get_device_last_used` | Identitet, postavke i zadnja oznaka prijenosa. Oznaka ne šalje naredbu satu. |
| Dnevni sažeci | `get_user_summary`, `get_daily_steps`, `get_stats_range` | Raspon služi samo za potvrđena polja. Za kalorije i mirovanje čuvati izvorni datum i potvrdu cijelog dana. |
| San i oporavak | `get_sleep_data`, `get_training_readiness` | Faze, mjerenja i Sleep Coach samo kad su prisutni. Recovery Time nakon vježbe vezati samo uz jednoznačno vremensko očitanje. |
| Puls i stres | `get_heart_rates`, `get_stress_data`, `get_spo2_data` | `get_studio_dated_hrv_raw`, `get_studio_dated_spo2_raw`, `get_studio_dated_hydration_raw`, `get_studio_health_status_range`. Dnevni prosjek ne zamjenjuje seriju. |
| Profil i tijelo | `get_weigh_ins`, `get_body_composition`, `get_heart_rate_zones` | `get_studio_fitness_age_detail`, `get_studio_fitness_age_daily`. Današnje postavke ne preslikavati na stare datume. |
| Izvedba | `get_vo2max_trend`, `get_running_tolerance_trend`, `get_hill_score`, `get_endurance_score`, `get_race_predictions` | `get_studio_running_economy_daily`, `get_studio_endurance_daily`, `get_studio_race_predictions_daily`, `get_studio_personal_records`. Čuvati službene rezultate odvojeno od procjena. |
| Trenažno opterećenje | Dovršene aktivnosti i njihovi sažeci | `get_studio_dated_load_ratio` prema ugovoru podržanih datuma i polja. |
| Aktivnosti i dionice | `get_activities`, `get_activity`, `get_activity_splits`, `get_activity_typed_splits`, `get_activity_exercise_sets` | Prvo popis svih sportova bez duplikata. Zatim odabrani detalji prema sportu i izvornom ID-u. |
| FIT i putanja | `get_activity_fit_messages` | `get_studio_activity_fit_page`, `get_studio_gps_catalogue`, `get_studio_activity_gps`. Usporediti datum, trajanje, udaljenost i uzorke. Pohraniti provjerene serije bez izvornog FIT-a. |
| Oprema | `get_activity_gear` | `get_studio_gear_inventory_page`, `get_studio_activity_gear_rich`. Povezati potvrđenu opremu uz aktivnosti, uključujući umirovljenu ako je dostupna. |
| EKG | Ovisi o podršci uređaja | `get_studio_ecg_list`, `get_studio_ecg_detail`. Zasebno provjeriti popis i dostupne valne oblike. |

Runna planovi, prognoza, radar, lokalna karta, prehrana, bilješke, laboratorijski dokumenti i AI postavke imaju zasebne izvore. Uvoz Garmin povijesti sam ih ne popunjava. Postojeće lokalne postavke i korisničke zapise treba sačuvati.

## Provedba i provjera prije objave

1. **Prazno računalo.** Pripremiti predprovjeru ovisnosti bez privatnih putanja i pregled podrške alata. Testirati bez klijenta, bez prijave, s osnovnim klijentom i s punim proširenjem. Novi korisnik bez ijednog trčanja ili Hill Scorea mora moći otvoriti dostupne podatke.
2. **Vlasništvo i odobrenje.** U probnoj praznoj bazi vezati samo korisnički potvrđeni identitet. Testirati pogrešan račun, naknadnu promjenu računa, dvije otvorene kartice i prekid između provjere i spremanja. Bez automatskog miješanja i prepisivanja zapisa.
3. **Red i nastavak.** Jedan vlasnik MCP sesije i najviše jedan aktivan čitač. Ponovno iskoristiti provjeru pokrivenosti i upise u [dnevnu arhivu](studio_analytics/daily_source_archive.py) i [arhivu aktivnosti](studio_analytics/mcp_activity_refresh.py). Trajno čuvati samo odobreni opseg, napredak, zadnji potvrđeni blok i razloge preskakanja koje se ne može izvesti iz arhive. Za nepoznat početak povijesti tražiti datum ili dokaz potpunog raspona. Ne zaključiti kraj povijesti nakon prvog praznog dana.
4. **Zaštite i provjere.** Zadržati dnevni limit, odgodu izvora, provjere identiteta i privatne putanje. Na ograničenje 429 poštovati rok. Kod nejasne prijave ili nepotvrđenog ishoda zaustaviti uvoz. Ne ponavljati pozive otvaranjem novih sesija. Testirati prekid mreže, zatvaranje Studija, promjenu sata, prazne dane, naknadni prijenos, aktivnost bez GPS-a i povijest dulju od godine.
5. **Završna kontrola.** Na istoj probnoj arhivi drugi prolaz mora preskočiti potvrđene stavke i dohvatiti samo legitimne rupe. Provjeriti da otvoreni alati preuzimaju nove lokalne podatke bez dodatnih zahtjeva prema Garminu. Nakon završetka ili otkazivanja više nema privremenog posla, a redovita obnova uredno radi. Pokus sa stvarnim računom i objavu provesti tek nakon zasebnog odobrenja opsega.

# Lokalna dijagnostika i oporavak

Za svaki novi alat i nadogradnju primijeni [pravila razvoja i evidenciju poboljšanja](METODE_RAZVOJA.md). Prije završetka dopuni zapis o metodi i provjerama te potvrdi usklađenost s privatnim Wikijem.

## Nedostupan Studio i planirano održavanje

Gumb „Pokušaj ponovno” provjerava lokalnu vezu i stanje Studija. Ako aplikacija radi, ponovno otvara odabrani prikaz. Ako se stranica nikad nije učitala na tom uređaju, bez mreže se ni zaslon oporavka ne može preuzeti. Za taj slučaj unaprijed spremi poveznicu na pokretač.

- Na računalu otvori [Pristup Studiju](http://127.0.0.1:8791/studio-recovery/). Odaberi „Upari uređaj” i odaberi „Prikaži kod za mobitel”.
- Na mobitelu otvori putanju `/studio-recovery/` na istoj privatnoj HTTPS adresi Studija. Upari ga kodom s računala. Kod vrijedi tri minute za najviše pet pokušaja. Uparivanje vrijedi 90 dana u tom pregledniku. S računala se mogu ukloniti sva uparivanja.
- Gumb za pokretanje radi samo kad je potvrđeno da je Studio zaustavljen. Nakon potvrde poziva postojeći Windows zadatak samo jednom. U slučaju nejasnog odgovora ne ponavljaj radnju naslijepo. Provjeri stanje. Ako Studio radi, korisnik se može vratiti u aplikaciju. Pokretač ne gasi procese.
- Pokretač se otvara uz prijavu istog korisnika u Windows. Računalo mora biti uključeno, a korisnik prijavljen. Za pristup s mobitela potrebna je privatna Tailscale veza. Ograničenja su vezana uz lokalni račun, postojeći zadatak i provjereni poslužitelj. Ne uključuj Funnel.

### Prije planirane pauze

Za ovaj postupak i dalje vrijedi odobrenje opsega i povratka iz lokalnog AGENTS.md. Ako je pokretač instaliran, nakon završetka redovnog ciklusa, prije odobrenog zaustavljanja obavezno uključi održavanje. Uporabi samo instalirani lokalni primjerak.

```powershell
$recovery = Join-Path $env:LOCALAPPDATA 'Garmin Performance Studio\Privatni podaci\studio-recovery\controller.py'
py -3.14 -I -B -X utf8 $recovery begin
if ($LASTEXITCODE) { throw 'Održavanje nije potvrđeno' }
(Invoke-RestMethod -Uri 'http://127.0.0.1:8791/studio-recovery/status' -NoProxy).state
```

Pričekaj potvrdu `maintenance`. Ponovno provjeri mirovanje radnika. Oznaka održavanja blokira pokretanje iz preglednika, a radnik se pauzira zasebnim postojećim postupkom. Ne prepisuj oznaku ručno. Tijekom službene objave i povrata isti pokretač automatski poštuje zaključavanje iz `production_publish.py`.

Po završetku, prekidu ili otkazivanju vrati odobreno izdanje i provjeri da radi prije uklanjanja oznake.

```powershell
py -3.14 -I -B -X utf8 $recovery end
if ($LASTEXITCODE) { throw 'Provjeri oznaku održavanja' }
(Invoke-RestMethod -Uri 'http://127.0.0.1:8791/studio-recovery/status' -NoProxy).state
```

Očekuje se `running` ili `busy`. Kod sukoba, promjene zadatka, neprovjerenog izdanja ili neriješenog dohvata sačuvaj zaštite i primijeni dijagnostiku u nastavku. Ne briši red, evidenciju zahtjeva, brojač ni stanje prijave.

### Jutarnja potvrda prethodnog dana

Radnik nakon vezanja računa čita `get_device_last_used` u postojećem desetominutnom ciklusu. Promjena vremena prijenosa dopušta obnovu dostupnih mjerenja u tom prolazu. Ostaju rokovi za ponavljanje, ograničenja izvora i zaseban ritam profila. Uspješna potpuna mjerenja sa sata mogu pri istoj oznaci preskočiti dva prolaza. Ručna obnova, katalog aktivnosti i jučerašnji sažetak ostaju neovisni. Nepouzdana oznaka ukida preskakanje.

Prvi valjani završetak sna na današnji datum otvara provjeru jučerašnjeg sažetka, uključujući noću već pročitan zbroj. Ako zapisa sna nema, zamjenski okidač je prvi evidentirani današnji prijenos od 04:00 po zagrebačkom vremenu. U odsutnosti obaju signala koristi se prvi slobodan ciklus od 10:00. Naknadni završetak sna može zahtijevati novu potvrdu. Nepotpuni odgovori ne zatvaraju dan. Pregled i Prehrana razlikuju privremenu potrošnju od potvrđene, a zasebni prehrambeni cilj zadržava svoja pravila.

## Pregled V1.1

[Provjere i tehnologije](PREGLED_V1.md) · [Revizija](PREGLED_V1_REVIZIJA.md) · [Kontrolni popis](PREGLED_V1_TODO.md). Za dnevnu procjenu provjeriti obuhvat aktivnosti, izvorne procjene, stvarnu nulu i prikaz bez procjena. Za mjerenje učinka koristiti odvojeno prvo i ponovljeno otvaranje.

**Čuvanje paketa.** Uvijek očuvati aktivni i prethodni manifest sa svim referenciranim datotekama. Starije datoteke ostaju dok se ne utvrdi koriste li ih drugi podržani povrati, otvorene kartice ili PWA predmemorije. Prije uklanjanja provjeriti sigurnosnu kopiju i dostupnost odgođenih modula. Ovaj prolaz ne briše starije resurse.

## Pregled nakon sedam dana normalnog korištenja

Iz korijena aktivne instalacije pokrenuti ove naredbe u PowerShellu. Ako je baza premještena, koristiti odgovarajući direktorij uz bazu.

```powershell
py -3.14 studio_history.py garmin-dashboard.diagnostics.history --hours 24
py -3.14 studio_history.py garmin-dashboard.diagnostics.history --hours 168
py -3.14 scripts/storage_review.py .
(Get-ChildItem garmin-dashboard.diagnostics.history -File | Measure-Object Length -Sum).Sum
```

Prvi i posljednji sat vezani su za UTC. Razdoblje uključuje tekući nepotpuni sat. Usporediti sampledMinutes s očekivanim brojem minuta rada. Praznine znače da nema uzorka. Kontrolirati zadnjih 24 sata i tjedan odvojeno. Za arhiviranje izvještaja koristiti lokalni privatni direktorij. Usporediti broj i veličinu kopija s početnim inventarom.

- API p50 i p95 su gornje granice histogramnih razreda, maksimum je izmjeren. Broj slow za API predstavlja zahtjeve od najmanje jedne sekunde. errors broji HTTP 5xx i prekinute zahtjeve bez poslanih zaglavlja. Provjeriti i lokalni background-server.log za iznimke izvan HTTP zahtjeva.
- Za zastoje usporediti vremenske oznake i predloške ruta u recentSlow s mjerenjima sqlite lock (čekanje aplikacijskog zaključavanja), sqlite commit, health write lock i health archive. Blizina događaja sama po sebi ne utvrđuje uzrok. Po satu ostaju posljednja 32 događaja, brojači obuhvaćaju sve događaje.
- source429PerFetch mjeri odbijene dohvaćene izvore, completeShare potpunost šest osnovnih grupa u pregledu, source stale fallback broj vraćanja spremljenog izvora nakon problema. To su različiti nazivnici. cacheHitRate vrijedi za izvorni cache. Vrijednost null znači da uzorak nema nazivnik.
- workerPeak je najveći uzorkovani broj aktivnih i neriješenih poslova pri minutnom očitanju. Kratki vrhovi mogu proći između očitanja.
- Agregati se zamjenjuju atomarno u najviše 169 satnih datoteka uz privremenu datoteku tijekom upisa. Nagli prekid može izgubiti događaje nakon zadnjeg uspješnog spremanja. Ako izvještaj nema pokriće, pregledati log za pogreške pisanja ili nedostatak prostora. Povijest je lokalna uz bazu, izvan web direktorija. Ne uključuje stvarne URL-ove, sadržaj upita, identitete ni zdravstvene vrijednosti.

## Kopije i povrat na prethodno izdanje

storage_review.py je isključivo dry-run. Predlaže dnevne kopije za 14 dana, tjedne za 12 tjedana i mjesečne za godinu dana. Ista kopija može pokrivati više razdoblja. Čuvati najnoviju kopiju i direktorije izdanja za rollback. Svako brisanje zahtijeva zasebno odobrenje. Za procjenu prostora koristiti oko 38 veličina pune baze uz zasebni prostor za izdanja, ručne kopije i budući rast fotografija.

Za rollback zaustaviti zakazani zadatak i provjeriti je li pripadajući proces oslobodio port. Vratiti prethodne verzije promijenjenih poslužiteljskih datoteka i provjereni dist iz backups/<izdanje>. Ponovno pokrenuti zadatak i provjeriti zdravlje i učitavanje modula. Ova izmjena koristi shemu 18. Povrat izvornog koda čuva korisničke zapise nastale nakon aktivacije.

## Oporavak na zamjenskom računalu

1. Dohvatiti provjereni izvorni commit iz manifesta izdanja. Instalirati Python 3.14 i ovisnosti iz requirements.txt te Node i pnpm prema projektu. Pokrenuti pnpm install --frozen-lockfile i pnpm build ili koristiti paket izdanja uz provjeru SHA-256 po manifestu.
2. Vratiti posljednju valjanu SQLite backup kopiju u zaseban direktorij. Na njoj provjeriti PRAGMA integrity_check, PRAGMA foreign_key_check i user_version. Za kopiranje otvorene baze koristiti SQLite backup API. Baza uključuje zdravstvenu arhivu, prehranu i fotografije.
3. Postaviti put baze i kopija, host i port prema .env.example. Privatne .env i .env.local, Garmin autentifikaciju, ključeve za integracije i konfiguraciju Tailscalea vratiti iz ovlaštenog sigurnog spremišta ili ponoviti autorizaciju. Provjeriti dozvole nad kopijama i konfiguracijom. Git sadrži aplikacijski kod.
4. Najprije otvoriti lokalnu instancu na zasebnom portu. Provjeriti /api/health, učitavanje glavnih modula i zadnjih očekivanih unosa. Zatim ponovno postaviti Windows zadatak za start i Tailscale pristup te ponoviti provjeru iz korisničke mreže. Izmjeriti vrijeme od početka oporavka do ove provjere.
5. Periodična kopija nastaje pri pokretanju i nakon 24 sata rada. Provjeriti starost zadnje uspješne kopije. Procijenjeni RPO pri redovnim uspješnim kopijama je do oko 24 sata za kvar lokalne baze. Za gubitak računala RPO i RTO ovise o provjerenoj kopiji i konfiguraciji izvan njega.

## Fizički Android

Proći korake na testnom dnevniku. Zabilježiti uređaj, verziju sustava i preglednika, datum, mrežu te rezultat svakog koraka.

1. Na Wi-Fi otvoriti aplikaciju, otvoriti Dodaj unos, upisati količinu stvarnom tipkovnicom te provjeriti dostupnost potvrde. Otići u pozadinu i vratiti se uz očuvanje unosa.
2. Otkazati fotografiranje, zatim snimiti fotografiju, vratiti se iz kamere i spremiti. Provjeriti automatsko zatvaranje, minijaturu uz kalorije i otvaranje pune slike.
3. Dodati još dvije fotografije istom obroku, zamijeniti jednu i ukloniti jednu. Potvrditi stanje nakon osvježenja.
4. Uz otvoren nacrt prijeći s Wi-Fi na mobilnu mrežu preko Tailscalea. Prekinuti vezu, vratiti mrežu i ponoviti radnju. Provjeriti datum, očuvanje nacrta i broj spremljenih unosa.
5. Ostaviti aplikaciju u pozadini preko ponoći. Provjeriti odabrani dan i nastavak rada nakon povratka.

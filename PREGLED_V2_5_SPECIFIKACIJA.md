# Pregled V2.5 za Garmin Performance Studio

> **Povijesna specifikacija prototipa.** Za implementiranu [verziju V1.1](PREGLED_V1.md) vrijede nova pravila sažetka, prikaz vremena mjerenja i srednji prsten s procijenjenim gubitkom znojem. Podaci i ciljevi vode u primjerima niže odnose se na izvornu demonstraciju.

**Funkcionalna i tehnička specifikacija za plan implementacije** · 13. prosinca 2026. · revizija 1

Cilj je u jednom tabu pokazati kakav je odabrani dan, što je na rasporedu, što je već odrađeno i gdje korisnik može provjeriti podatke. Polazište je spojeni prototip V2.1, V2.2, V2.3 i V2.5 sa svih 15 scenarija. **V2.4 je izričito izostavljen.** Postojeći tab Prehrana ostaje mjesto za upravljanje prehranom.

**Glavni zaključak za planiranje.** Sučelje se može graditi oko postojećeg prikaza odabranog dana u Svelteu. Najprije treba provjeriti pokrivenost stvarnih podataka za tjedan, puls i stres unutar dana te dogovoriti način ručnog povezivanja trčanja s izmijenjenim planom. O tim odlukama ovise točnost zbrojeva, stanje kartica i broj potrebnih promjena na poslužitelju. Prvi koristan dio za ugradnju je pregled jednog dana samo za čitanje s vezama na postojeći dnevnik i analizu aktivnosti.

| Što se opisuje | Mjerodavni izvor i granice |
|---|---|
| **Prototip** | `Pregled-V2.5-offline.html`, 173 746 bajtova. Radi iz lokalne datoteke s oglednim podacima. Isto sučelje moguće je reproducirati iz `tmp/concepts/v25/` u pregledanoj radnoj kopiji. |
| **Radna kopija** | `Garmin Performance Studio`, grana `codex/overview-integrity-v3`, HEAD `2ace9ac706539ded71484383d87a785c35d27583`. Pregled uključuje lokalne izmjene i nove datoteke koje još nisu u tom commitu, uključujući `frontend/src/overview/`. Sam checkout navedene revizije nije dovoljan za rekonstrukciju. |
| **Prijedlog** | Preporučene nove odgovornosti, tipovi i redoslijed izrade. Nova imena komponenti i ugovora nisu postojeće rute. Odluke koje trebaju potvrdu izdvojene su u poglavlju 10. |
| **Granice provjere** | Čitani su lokalni izvori, konfiguracija, testovi i generirani prikaz. Provjere V2.5 izvedene su u izoliranom Chromiumu. Stvarni računi, baze i udaljena produkcijska instanca nisu ispitivani. Dokument ne potvrđuje aktivaciju verzije. |

U nastavku su putanje relativne prema korijenu projekta. Kratka imena poput `week.js` u opisu prototipa znače `tmp/concepts/v25/week.js`. Svi brojevi o spavanju, pulsu, treningu i vremenu u primjerima služe testiranju sučelja.

## Sadržaj

1. [Što korisnik dobiva i što ostaje u drugim tabovima](#opseg)
2. [Tehnologije, ovisnosti i izrada](#tehnologije)
3. [Dnevni sažetak, Runna, izvedba i tjedni kalendar](#dan)
4. [Pokazatelji, povijest, tijek dana i popratne kartice](#mjerenja)
5. [Prilagodba, navigacija, izgled i pristupačnost](#prikaz)
6. [Svih 15 scenarija s kontrolnim vrijednostima](#scenariji)
7. [Postojeća aplikacija i integracijske točke sučelja](#sucelje)
8. [Poslužitelj, izvori i podatkovni ugovori](#izvori)
9. [Prijedlog arhitekture i pravila obrade podataka](#model)
10. [Plan provedbe, otvorene odluke i rizici](#plan)
11. [Kriteriji prihvata, provjere i uvođenje](#provjere)
12. [Karta izvora i reprodukcija prototipa](#datoteke)

Za dizajn i provjeru ponašanja krenuti od poglavlja 1, 3–6. Za procjenu razvoja i planiranje promjena krenuti od 7–10. Za provjeru dovršenosti koristiti scenarije iz 6 i kriterije iz 11.

<a id="opseg" name="opseg"></a>

## 1. Što korisnik dobiva i što ostaje u drugim tabovima

### 1.1. Raspored i primarni zadaci

Početni prikaz spaja tri prethodna koncepta. „Moj dan” sažima dan i nudi ulaz u dnevnik, „Trening” spaja plan, uvjete i rezultat, a „Tijek dana” povezuje mjerenja s događajima. V2.5 uvodi tjedan, uređivanje sadržaja i sklopivu navigaciju. U aplikaciji korisnik bira datum. Brojevi scenarija, ogledni sat, demonstracijski tekstovi i prečaci između primjera pripadaju samo prototipu.

```text
Zaglavlje       Performance Studio · datum i vrijeme · odabir primjera · Prilagodi
Prvi red        Dnevni sažetak i pokazatelji          │ Runna trening
Drugi red       Kalendar treninga preko cijele širine
Donji dio       Tijek dana i događaji                 │ Aktivnost i ciljevi
                                                      │ Mjerenja dana
                                                      │ Vremenska prognoza
                                                      │ Trenažno opterećenje
Podnožje        Oznaka oglednih podataka i upute
Donja traka     Pregled · Trening · Tjedan · Tijek dana · Više · Sklopi
```

Na uskom zaslonu redoslijed od vrha prema dnu odgovara retcima sljedeće tablice. Broj kartica ovisi o dostupnosti. Važan je redoslijed čitanja i tipkovnice nakon prilagodbe, čak i kad se sadržaj vizualno rasporedi u dva stupca.

| Red | Ključ kartice | Pitanje korisnika | Glavna radnja | Podaci bez kojih se mijenja prikaz |
|---:|---|---|---|---|
| 1 | `sazetak` | Kako je prošla noć i što je danas bitno? | Otvori objašnjenje, izvor, trend ili dnevnik | Odabrani datum, vrijeme, mjerenja, baza, status plana i zapisa |
| 2 | `trening` | Što trebam odraditi ili što sam odradio? | Pregledaj dionicu, izvorne upute, satnicu, raspored ili izvedbu | Plan, trajanje, termin, aktivnosti, pouzdanost veze i prognoza |
| 3 | `tjedan` | Koliko je planirano, koliko je odrađeno i što slijedi? | Promijeni razdoblje, otvori datum ili pripadajući trening | Sedam datuma s pokrivenošću rasporeda i aktivnosti |
| 4 | `tijek` | Što se događalo u trenutku mjerenja? | Uključi serije, pomiči pokazivač, odaberi događaj | Uzorci s vremenima, aktivnosti i kontekst. Za sutra je ovdje raspored. |
| 5 | `ciljevi` | Kako napredujem prema ciljevima? | Odaberi prsten ili red cilja | Koraci, voda, intenzivne minute, ciljevi i aktivne kalorije |
| 6 | `mjerenja` | Kako mogu provjeriti pojedinosti? | Promijeni podkarticu ili razdoblje zona | San, oporavak, kretanje i pokrivenost zona pulsa |
| 7 | `vrijeme` | Kakvi su uvjeti u odabrano vrijeme? | Odaberi sat ili vrati zadani termin | Lokacija, dan, sat, svježina i pokrivenost prognoze |
| 8 | `opterecenje` | Kakav je status treninga u zadnjih sedam dana? | Otvori detalje i objašnjenje | Status, akutno i kronično opterećenje te podaci o trčanjima |

Sve kartice imaju neovisno sklapanje. Dnevnik, grafovi i dijalozi detalja otvaraju se iz pripadajuće kartice. Ne stvaraju dodatne stalne kartice.

### 1.2. Granice odgovornosti

| Mjesto | Što ostaje tamo | Veza s Pregledom |
|---|---|---|
| **Prehrana** | Unos, uređivanje i brisanje obroka, vode i dodataka, zalihe, katalog, nutritivne vrijednosti, ciljevi prehrane i bilanca | Zadržati informativni prikaz dotadašnje hidratacije i oznaka događaja kad su dostupni. Bez novog obrasca za unos, jelovnika ili računanja bilance u Pregledu. Aktivne kcal označavaju aktivnost. |
| **Trening & Load** | Detalji sportskih aktivnosti, analiza trčanja, oprema, puni trenažni izvještaji i plan naspram izvedbe | Otvoriti postojeći prikaz za točan ID, vrstu i datum aktivnosti. Ne mijenjati sadržaj tog taba u ovom zahvatu. |
| **Laboratorij** | Nalazi, krvne i druge pretrage te EKG | Oporavak i dnevni pokazatelji ostaju dostupni iz Pregleda. Čuvati postojeće duboke poveznice. Otvaranje Pregleda ne zahtijeva arhivu nalaza. |
| **Postojeći detalji Pregleda** | Osobne reference, dnevnik, detaljne analize, mjerenja i izvori za koje sažetak nema zasebnu karticu | Očuvati dostupnost kroz postojeća sidra i navigaciju. Popis osam kartica nije popis svih alata koje aplikacija već ima. |

### 1.3. Najvažniji korisnički tokovi

1. **Jutro.** Sažetak → O sažetku → Mjerenja i trendovi → odabir datuma na grafu. Iz sažetka je dostupan i „Kako se osjećaš?”.
2. **Prije treninga.** Runna → odabir dionice → Izvorne upute → Termin → usporedba početka, sredine i kraja → povratak na izvorni termin.
3. **Nakon treninga.** Kalendar → dan → aktivnost → Analiza trčanja → RPE → Tijek dana na istoj aktivnosti. Bicikl i šetnja imaju vlastite detalje.
4. **Promijenjen plan.** Provjeri izvorni i novi plan → poveži odabranu aktivnost → provjeri rezultat u sažetku, treningu i tjednu → poništi.
5. **Nedostatak podataka.** Izvori → utvrdi što nedostaje i do kojeg je vremena zapis potpun → otvori dostupnu povijest ili dnevnik.
6. **Prilagodba.** Odaberi profil zaslona → promijeni redoslijed, pokazatelje i razdoblje → spremi → ponovno otvori → po potrebi vrati zadano.

<a id="tehnologije" name="tehnologije"></a>

## 2. Tehnologije, ovisnosti i izrada

### 2.1. Što se izvršava u samostalnom HTML-u

| Sloj | Korištene tehnologije i uloga |
|---|---|
| Dokument | HTML5, `lang="hr"`, UTF-8, mobilni viewport s `viewport-fit=cover`, semantički `header/main/article/nav/footer`, dijalozi, gumbi, obrasci, oznake i tablični brojevi |
| Logika | Izvorni JavaScript u jednom umetnutom `script` bloku, funkcije i zatvaranja, objekti, `Map` i `Set`, DOM, delegiranje događaja, `dataset`, `URLSearchParams`, `matchMedia` i `localStorage`. Sve se izvodi u pregledniku. |
| Stil | CSS Grid i Flexbox, prilagođene varijable, `clamp()`, `minmax()`, `@media`, `@container`, `cqw`, `:has()`, `color-mix()`, gradijenti, maske, `backdrop-filter`, `dvh` i sigurni rub zaslona |
| Grafika | Ugrađeni SVG s putanjama, simbolima, gradijentima, ponovljenim elementima `use` i krugovima. Planinski krajolik, ikone, mali grafovi, zone i linijski grafovi ne zahtijevaju vanjske slike, fontove ni biblioteku za grafikone. |
| Interakcija | Pointer Events i hvatanje pokazivača nad grafom, tipkovnica, HTML Drag and Drop za redoslijed kartica, izvorni `dialog.showModal()`, `range`, `select`, `textarea`, povrat fokusa i ARIA |
| Lokalizacija | Prikaz brojeva i datuma `hr-HR`, sat 00–23, vremenska zona `Europe/Zagreb`. `Intl.DateTimeFormat('sv-SE', …)` služi za današnji ključ `YYYY-MM-DD`. Pomaci datuma uzimaju podne UTC radi računanja kalendarskih dana. |
| Izolacija | CSP s `default-src 'none'`, `connect-src 'none'`, `object-src 'none'`, `form-action 'none'` i `base-uri 'none'`. Dopušteni su umetnuti stilovi i skripte te slike `data:`. Svaki je zapis lokalni. Nema prijave, API poziva, CDN-a, novih kolačića ni servisnog radnika u tom HTML-u. |

**Važna razlika za razvoj.** Node.js sastavlja HTML prije distribucije. Pregledniku za otvaranje datoteke trebaju HTML, CSS i JavaScript. Svelte, TypeScript, ECharts, poslužitelj i baza podataka pripadaju aplikaciji. Iz Svelte datoteka tijekom izrade prototipa preuzimaju se vektorski elementi.

### 2.2. Aplikacija i lokalni alati

Verzije paketa za sučelje očitane su iz `pnpm-lock.yaml` (format 9.0) uz `package.json`. Python ovisnosti dolaze iz `requirements.txt`. Verzije alata označavaju pregledano lokalno okruženje i ne propisuju novu minimalnu verziju.

| Komponenta | Verzija | Gdje se primjenjuje |
|---|---|---|
| Node.js, pnpm | 24.24.0, 11.25.0 | Lokalne skripte, upravljanje paketima, izrada i testovi. Projekt je ES modul. |
| Svelte | 5.57.3 | `.svelte` komponente, `$props`, `$state`, `$effect`, reaktivna spremišta, `onMount` i zasebno montiranje unutar postojeće aplikacije |
| TypeScript, tipovi za Node | 6.0.3, 26.6.6 | `tsconfig.json` ima `strict`, ES2022, ESNext module, razrješavanje Bundler i `noEmit`. Tipovi za Node odvojeni su od verzije izvršnog okruženja. |
| Vite, `@sveltejs/vite-plugin-svelte` | 8.3.5, 7.3.1 | Razvojni poslužitelj i izrada. `vite.config.ts` koristi Rolldown, strogi redoslijed izvođenja i zasebnu skupinu za ECharts i zrender. |
| `svelte-check` | 4.7.7 | `pnpm check` za provjeru tipova i Svelte koda |
| Apache ECharts | 6.1.0 | `frontend/src/lib/charts.ts` registrira linije, stupce, raspršene točke, CanvasRenderer, ARIA, DataZoom, mrežu, legendu, oznake i pomoćne opise. Za male grafove prototipa dovoljan je SVG. Odabir prikaza za veće serije ovisi o pristupačnosti i mjerenju brzine. |
| `@playwright/test` | 1.64.1 | E2E i provjere lokalnog HTML-a. Ovaj prolaz koristio je Chromium 156.0.8078.4. |
| Python | 3.14.7 | `server.py`, obrada izvora, analitika, testovi i pakiranje offline primjerka. U standardnoj biblioteci su među ostalim `sqlite3`, `zoneinfo`, `datetime`, `urllib`, `asyncio` i `concurrent.futures`. |
| FastAPI, Pydantic, Uvicorn | 0.156.3, 2.14.2, 0.54.0 | HTTP sučelje i validacija u `app.py`, ASGI aplikacija `app:app`. Starlette pruža HTTP odgovore i GZip middleware. |
| `garminconnect`, `mcp` | 0.3.20, 1.30.0 | Podržani kanali čitanja na poslužitelju. `garmin_mcp_source.py` koristi MCP klijent preko standardnog ulaza i izlaza. Stvarni izvor ovisi o konfiguraciji. |
| SQLite i lokalna arhiva | Pythonov modul `sqlite3` | Dnevni zapisi, povijest, planovi, događaji i bilješke. Pohrana se vodi na poslužitelju. |
| Sučelja izvora | HTTP/JSON, iCalendar, vremenska prognoza | Garmin, Runna i vremenski podaci imaju odvojene datume, pokrivenost i vrijeme osvježavanja. Ugovori su u poglavlju 8. |
| `@zxing/browser` i Pillow | 0.2.1 i 13.0.0 | Projekt ih koristi za druge funkcije, primjerice skeniranje barkodova i obradu fotografija u Prehrani. Osnovni Pregled nema izravnu ovisnost o njima. |

Razvojno sučelje je u `frontend/`, zajednički resursi u `public/`, a rezultat izrade u `dist/`. Vite koristi `127.0.0.1:5173` i prosljeđuje `/api` na `127.0.0.1:8787`. To su lokalne zadane vrijednosti. Testna konfiguracija koristi zaseban priključak 8878.

### 2.3. PWA i značenje rada bez mreže

`frontend/src/App.svelte` prati `online/offline` i registrira `/service-worker.js` u sigurnom kontekstu. `public/manifest.webmanifest` sadrži podatke za instalaciju. Servisni radnik koristi Cache Storage s oznakom `garmin-performance-shell-v7`, sprema omotač, ikone i statičke resurse te pri navigaciji daje prednost mreži. Zahtjevi prema `/api/` izuzeti su iz tog predmemoriranja.

`public/training-outbox.js` ima IndexedDB bazu `gps-training-selections`, objektno spremište `edits` i slanje na `/api/analytics/training-selection/{day}`. Servisni radnik sluša događaj sinkronizacije za taj red. To je mehanizam za postojeći odabir treninga. Dnevnik, RPE, tjedan i buduće ručne veze zahtijevaju vlastite provjerene ugovore.

**Implikacija za V2.5.** Svi ogledni podaci dolaze u datoteci. Otvaranje instalirane aplikacije bez mreže samo po sebi ne jamči dostupnost stvarnog dana. Ako se kasnije želi čuvati zadnji uspješni dan na uređaju, zasebno odlučiti koje podatke, koliko dugo, za kojeg korisnika i kako pokazati njihovu starost. Za prvo izdanje preporuka je poštovati postojeće granice pohrane.

<a id="dan" name="dan"></a>

## 3. Dnevni sažetak, Runna, izvedba i tjedni kalendar

### 3.1. Otvaranje, vrijeme i odabir primjera

`page.html` postavlja `#stage` kao područje sadržaja. `app.js → render(id)` odabire stanje iz `sessions[id − 1]` i ažurira datum, naziv, sažetak, plan, tijek, dodatne kartice i kalendar. Pri promjeni primjera vraća pogled na početak i objavljuje opis promjene u `#announce`.

- Zadani je scenarij **06**. Parametar `?scenarij=9` otvara deveti primjer. Prihvaćaju se cijeli brojevi od 1 do 15. Nevaljan odabir vraća 06. Izmjena primjera unutar stranice ne zapisuje odabir u URL.
- Gumbi prethodni/sljedeći i tipke ←/→ kruže kroz svih 15 primjera. Globalne tipke ne smiju preuzeti rad dijaloga, polja za unos, klizača i grafova. Odabir naziva otvara skupine 01–03, 04–09, 10–11 i 12–15.
- Datum se računa pri učitavanju dokumenta. Primjeri 01–13 i 15 prikazuju isti lokalni datum s različitim stanjima. Primjer 14 prikazuje sutra. Vrijeme je zadano za svaki primjer i ne teče uživo.
- `s.now` je minuta oglednog dana, `s.latest` vrijeme zadnje valjane točke energije, `s.date` datum odabranog primjera. U aplikaciji treba dodati vrijeme posljednjeg uspješnog dohvata i stvarno vrijeme. Ne pripisivati sve izvore jednom satu.

### 3.2. Dnevni sažetak

`hero()` odabire ilustraciju prema vremenu. Zora vrijedi do 09:59, dan od 10:00 do 16:29, sumrak od 16:30 do 19:59, a noć od 20:00. Za budući datum odabire se dan. Djelomični i prazni zapisi dobivaju prigušenu ilustraciju. To su vizualni pragovi prototipa, bez izračuna stvarnog izlaska sunca.

| Element | Ponašanje prototipa | Za stvarne podatke |
|---|---|---|
| Kontekst, naslov i dvije do tri kratke tvrdnje | `data.js → catalog` već sadržava tekst za svaki primjer. `summaryFor` mijenja tekst kod potvrde u 15. | Sastaviti tekst iz činjenica za isti datum. Svaka tvrdnja mora imati izvor i moći se objasniti. Ne prenositi unaprijed napisane ogledne zaključke. |
| O sažetku | `openInsight` prikazuje odstupanje sna, HRV-a i pulsa od baze, prvu energiju nakon buđenja te zadnju energiju i vrijeme | Bez dovoljne baze prikazati raspoloživu brojku. Za budućnost objasniti kada se očekuju mjerenja. Otvaranje trendova bira HRV ako postoji, inače san. |
| Oznaka izvora | `openSources` prikazuje Garmin mjerenja i aktivnosti, Runna raspored, prognozu, bazu i stanje dnevnika | Prikazati po izvoru datum podataka, vrijeme dohvata i stanje. Oznaka „nije dostupno” ne znači da je stvarna vrijednost nula. |
| Primarna radnja | Za danas „Kako se osjećaš?” ili sažetak unosa. Za sutra „Pregled treninga”. | Budući datum nema dnevni upis. Dnevnik je dostupan i bez podataka uređaja. |
| Pokazatelji | Od jednog do četiri gumba. Na budući datum nema trake mjerenja. | Detalji, rasponi i serije u 4.1–4.2. Prilagodba u 5.2. |

**Prijedlog prioriteta za stvarni sažetak.** Prvo odrediti datum i valjanost podataka, zatim budući dan ili nepotpunost, neriješenu promjenu plana, odrađene aktivnosti, nadolazeći trening i potvrđeni odmor. U jutarnjem i večernjem kontekstu sažeti najvažnije dostupne činjenice o snu, kretanju i oporavku. Nedostatak jednog izvora ne treba sakriti valjanu informaciju drugoga. Tekst i detalji moraju proizlaziti iz istog izračuna.

### 3.3. Dnevnik osjećaja

`details.js → openJournal` postavlja vrijednosti iz prethodnog unosa ili ogledne početne vrijednosti. Raspoloženje je 1–5 s opisima Loše, Slabije, Dobro, Vrlo dobro i Odlično. Umor je 0–10. Početne su vrijednosti 3 i 4. Napomena ima najviše 400 znakova. Spremanje uklanja rubne razmake, zapisuje `s.journal = { mood, fatigue, note }`, zatvara dijalog, osvježava gumb, vraća fokus i prikazuje potvrdu.

Za stvarni zapis prikazati postojeću vrijednost ili prazno stanje, sačuvati ostala polja i čekati potvrdu upisa. Početni položaj klizača nije dokaz korisnikove ocjene. Zaštita od prepisivanja i razlika između polja `note` i `notes` opisane su u 8.3.

### 3.4. Runna plan i dionice

`plan.js → mountPlan` upravlja karticom treninga. Model ima `title`, `km`, `time` u minutama, `span` za tekst trajanja, `max` za dulju procjenu, `steps`, `offset` u danima i `index`. Korak nosi kilometre, izvorni tekst, dodatno objašnjenje i oznaku intenziteta kad je dostupna. Raspored je u `s.schedule`, probni termini u `s.starts`. Indeks je lokalna oznaka primjera.

| Predložak iz primjera | Termin i trajanje | Dionice |
|---|---|---|
| `7km Easy Run` | 17:00 ili 07:30 za već odrađeni ili nepotpuni zapis, 35–40 min | 7 km ugodnim tempom |
| `8km Intervals` | 17:30, 42–48 min | 2 km zagrijavanja, 4 × (800 m na 4:35/km + 200 m lagano), 2 km rastrčavanja |
| `20km Block Long Run` | 09:00, 1 h 40 min – 2 h | 5 km lagano, 10 km na 4:50/km, 5 km lagano |
| `10km Steady Run` | 07:30, 50–55 min | 2 km zagrijavanja, 6 km na 4:55/km, 2 km rastrčavanja. U 15 zamjenjuje plan od 7 km. |

- U planiranom stanju vidi se termin, udaljenost, procijenjeno trajanje, traka s relativnim duljinama dionica, izvorne upute i prognoza. Klik na segment ili pripadajući red otvara isti korak s rasponom kilometara, udjelom i objašnjenjem. Drugi klik ga sklapa.
- „Izvorne upute” prikazuju sve dionice i raspon svake brze i lagane dionice kod intervala. Izvorni tekst ostaje na jeziku plana. Kad struktura nije pouzdano određena, u aplikaciji sačuvati izvorni tekst i izostaviti nesigurnu raščlambu.
- „Raspored” prikazuje broj treninga, udaljenost i statuse planova. Odabir treninga mijenja sadržaj kartice. „Danas” ili „Natrag” vraća početni trening. Prikaz plana iz drugog dana ne smije neprimjetno promijeniti ostatak dnevnih podataka.
- U 03 i 10 prikazuje se potvrđeni odmor i prvi sljedeći trening. U 07 vidi se 25 minuta do početka. U 12 raspored postoji, dok izvedba čeka podatke. U 13 raspored je nepoznat. U 14 zasebna kartica prikazuje 09:00, očekivani kraj 10:40–11:00 i 20 km.
- **Ograničenje prototipa.** Promjena aktivnog plana privremena je u montiranoj kartici. Nakon ponovnog iscrtavanja može se vratiti početni trening. Trajna veza u aplikaciji treba koristiti identifikator plana i revizije. Popis u „Rasporedu” počinje datumom scenarija. Kalendar primjenjuje zasebna pravila.

### 3.5. Vremenski uvjeti uz trening

`weatherSheet` nudi probne početke u koracima od 30 min od 05:00 do 22:00. Isključuje završetak u ponoć ili kasnije te prošle termine današnjeg dana osim izvornog termina. Kod budućeg dana vrijedi samo ograničenje završetka.

Prikaz računa tri točke prema duljoj procjeni trajanja `max` u minutama. To su početak, početak + `round(max / 2)` i početak + `max`. Na svakoj su temperatura, osjet, vjetar, udari, vlaga i vjerojatnost oborina. „Izvorni termin” vraća početnu vrijednost u obrascu. „Primijeni” mijenja samo lokalni termin prognoze za taj trening. Satnica Runne, odbrojavanje, tjedan i glavna kartica vremena ostaju neovisni. U stvarnom prikazu jasno označiti kojem dostupnom satu pripada prognoza kada se termin nalazi između dva zapisa.

### 3.6. Odrađeni trening, potvrda i analiza

Usporedba pokazuje planiranu i ostvarenu udaljenost, procjenu i stvarno trajanje, razliku, prosječni tempo, puls i kalorije. Traka napretka ide do 100 %, a tekst čuva višak. Tempo u sekundama po kilometru iznosi `round(trajanje_s / udaljenost_km)` kada je udaljenost pozitivna. Razlika u metrima računa se iz nezaokruženih udaljenosti.

| Primjer | Sažetak i plan | Učinak na tjedan |
|---|---|---|
| 08, 09 i 11 | 7,22 km za 38 min 40 s, oko 5:21/km. Plan od 7 km premašen za 220 m. | Plan je ispunjen. Višak ostaje u otrčanim kilometrima. |
| 15 prije potvrde | Usporedba 10 km i 7,22 km nosi oznaku „Nepovezano”. Trčanje se može analizirati. | Ostvareni kilometri su vidljivi. Preostalo i broj ostvarenih planova ostaju nepoznati. |
| 15 nakon potvrde | „7,22 od 10 km”, djelomično odrađeno, −2.780 m. | Za zadnjih sedam dana nedostaje 2,78 km i ispunjena su 2 od 3 plana. |
| 15 nakon poništenja | Vraća se oznaka promijenjenog plana. | Vraća se neriješeno stanje. Aktivnost se ne briše niti ponovno pribraja. |

`setMatch` mijenja `s.confirmed`, sažetak i kalendar. Kartica plana sama ponovno iscrtava usporedbu. Prototip potvrđuje samo vezu s novim planom od 10 km. Nema trajne pohrane ni odabira između više starih planova.

`details.js → openAnalysis` otvara ogledni sažetak trčanja, osam redaka prolaza (sedam punih kilometara i 0,22 km), grafičku usporedbu tempa i odabir RPE-a od 1 do 10 ili bez ocjene. Zadnji parcijalni prolaz pretvara se u tempo po kilometru. U primjeru su prolazi i vrijednosti unaprijed zadani. RPE se čuva u `s.rpe` samo za taj primjer. U aplikaciji treba pozvati postojeću analizu s identitetom aktivnosti, sačuvati bilješku i pri povratku odabrati istu aktivnost.

### 3.7. Kalendar i njegova tri vremenska prozora

U `week.js → mountWeek` oznaka **T** predstavlja današnji datum u Zagrebu, **D** datum prikazanog primjera, a **P** ponedjeljak tjedna u kojem je T. Granice su uključive. Kalendar računa pomak plana prema D. Radna kopija aplikacije razlikuje datum odabranog dana od današnjeg datuma.

| Način | Granice u prototipu | Primjer za T = nedjelja 13. 12. 2026. |
|---|---|---|
| Ovaj tjedan | P do P + 6 | 7. – 13. prosinca |
| Zadnjih 7 dana | T − 6 do T | 7. – 13. prosinca |
| Sljedećih 7 dana | T + 1 do T + 7 | 14. – 20. prosinca |

Zadani je ovaj tjedan. Ako je D sutra izvan ovog tjedna, prototip za 14 otvara sljedećih sedam dana. Izbor ostaje u `s.weekRange` tog primjera. Na druge dane u tjednu prva dva prozora imaju različite granice.

Svaka pločica prikazuje dan u tjednu, datum, ulogu danas/sutra kada je relevantna, ikonu i status. Statusi su odmor, slobodan dan, plan, ostvareno, djelomično ostvareno, bicikl, šetnja, potrebna potvrda, dio zapisa ili bez zapisa. Uži prikaz skraćuje tekst. Puni opis ostaje u pristupačnom nazivu gumba.

**Klik na datum otvara dijalog, bez promjene glavnog dana.** Strelice unutar njega prelaze samo kroz odabranih sedam dana. Pojavljuju se status, Runna termin i procjena, dostupne aktivnosti, razlika prema planu kad je poznata, san, energija, HRV i puls za dane s poviješću. Za budućnost se prikazuje prognoza u terminu plana ili u podne. Gumbi za plan ili potvrdu pojavljuju se uz poznati plan. Analiza i povratak na Tijek dana u ovom primjeru vezani su za aktivnost odnosno sadržaj glavnog dana. Mogućnost otvaranja drugog stvarnog datuma treba izričito dodati pri integraciji.

### 3.8. Izračuni i ograničenja kalendara

| Podatak | Pravilo prototipa | Što provjeriti u aplikaciji |
|---|---|---|
| Planirano | Zbroj planiranih udaljenosti na sedam datuma. Bez rasporeda prikazuje se crtica. | Razlikovati nepotpunu kilometražu, prazan potvrđen raspored i nedostupan izvor. |
| Otrčano | Zbroj stvarnih udaljenosti trčanja, uključujući još nepovezano trčanje. U budućem razdoblju crtica. | Očistiti duplikate po ID-ju i uključiti sva trčanja, a bicikl i hodanje isključiti iz kilometara. |
| Preostalo | U primjeru je zbroj `max(0, plan − stvarno)` po danu. Kod nepoznatog plana, nepotpunog zapisa ili nepotvrđenog odnosa crtica. | Za stvarne podatke računati po pojedinom važećem planu i njegovoj priznatoj izvedbi. Višak jednog treninga ne smanjuje drugi. |
| Trčanja po planu | Broj trčanja koja su povezana i dosegnula udaljenost / broj planiranih trčanja s pozitivnom udaljenošću. Bez nazivnika ili pouzdanog odgovora crtica. | Odvojiti „povezano”, „dovršeno” i „dosegnuta udaljenost”. Posebno dogovoriti tretman vremenskih treninga i otkazanih planova. |
| Sve aktivnosti | Zbroj trajanja svih uključenih sportskih zapisa u sekundama, uključujući bicikl i šetnju. U budućnosti crtica. | Ne pribrajati odmor, san, planirano vrijeme ili isti zapis dvaput. Nepotpuni poznati zbroj označiti kao takav. |

Ugrađeni prethodni zapisi su trčanje od 5,12 km na T−5 za 28 min 30 s, bicikl od 12 km na T−4 za 30 min i trčanje od 6,26 km na T−2 za 32 min 10 s. Dva su trčanja planirana na 5 i 6 km. Zajedno daju 11,38 km trčanja i 1 h 30 min 40 s svih aktivnosti. Scenarij 09 dodaje 7,22 km za 38 min 40 s i 9 km bicikla za 20 min 30 s. Rezultat je 18,6 km trčanja i 2 h 29 min 50 s svih aktivnosti.

**Granica simulacije.** `day()` bira prvi odgovarajući plan i prvo trčanje. Nema općenitog uparivanja više trčanja u danu. `archive` u toj funkciji je ogledni objekt, odvojen od SQLite arhive aplikacije. Datumi bez primjera u njemu mogu izgledati kao dani odmora. U stvarnoj aplikaciji tvrdnja o odmoru zahtijeva valjanu pokrivenost rasporeda.

<a id="mjerenja" name="mjerenja"></a>

## 4. Pokazatelji, povijest, tijek dana i popratne kartice

Sve putanje u ovom odjeljku polaze od `tmp/concepts/v25/`. Opisano je ponašanje **offline prototipa**. Vrijednosti, ciljevi, rasponi i raspodjele služe demonstraciji sučelja. Prije povezivanja sa stvarnim zapisima treba zamijeniti simulacije i potvrditi značenje svakog polja.

### 4.1. Sedam pokazatelja i njihovi detalji

`app.js → metricStrip()` gradi gumbe prema odabranim pokazateljima. `layout.js → openIndicator()` razdvaja četiri pokazatelja s poviješću od tri koja imaju samo dnevne detalje.

| Pokazatelj i ključ | Što se vidi na kartici | Što otvara odabir |
|---|---|---|
| San · `sleep` | Trajanje, ocjena do 100 i razlika u minutama prema medijanu | Trajanje, faze, ocjena sna, vrijeme buđenja i trend |
| Body Battery · `bb` | Zadnja vrijednost do 100, vrijeme i najveća vrijednost ili oznaka „Dio dana” | Dnevna krivulja energije s minimumom i maksimumom ili trend zadnje dnevne vrijednosti |
| Noćni HRV · `hrv` | Vrijednost u ms, medijan i položaj u rasponu | Trend, trajanje sna i puls u mirovanju za istu noć |
| Puls u mirovanju · `rhr` | Otkucaji u minuti, medijan i položaj u rasponu | Trend, trajanje sna i HRV za istu noć |
| Koraci · `steps` | Broj koraka, cilj i zaokružen postotak | Dnevni cilj, ostvarenje do jedne decimale, preostali koraci i skok na odabrani cilj |
| Stres · `stress` | Posljednja dostupna vrijednost do 100 i vrijeme uzorka | Zadnja, najmanja i najveća vrijednost, broj uzoraka i uključivanje stresa u Tijeku dana |
| Zadnji puls · `hr` | Posljednji dostupan puls u bpm i vrijeme uzorka | Isti skup statistika kao za stres i uključivanje pulsa u Tijeku dana |

San, HRV i puls u mirovanju dobivaju naglašeni tekst kad su izvan oglednog raspona. `base.js → spark()` izrađuje mali SVG graf ako postoje barem dvije konačne vrijednosti. Za san, HRV i puls u mirovanju uzima zadnjih sedam dana, a za energiju, puls i stres uzorke tekućeg dana. Koraci nemaju niz uzoraka. Graf se prekida na praznoj vrijednosti. Kompaktni prikaz skriva dodatni opis ispod vrijednosti.

Svaki pokazatelj može imati vlastito vrijeme zadnjeg zapisa. U prototipu `s.latest` prati Body Battery, dok puls i stres traže zadnji dostupan uzorak zasebno. Vrijeme zadnjeg uzorka energije stoga nije pouzdano vrijeme posljednje sinkronizacije svih izvora.

### 4.2. Dijalog „Mjerenja i trendovi”

`health.js → openHealth()` otvara odabrani pokazatelj s početnim razdobljem iz `prefs().days`. Promjena pokazatelja zadržava otvoreno razdoblje. Privremena promjena razdoblja u dijalogu ne mijenja korisnikovu početnu postavku.

| Pokazatelj | Ogledni medijan | Ogledni raspon uključujući granice |
|---|---:|---:|
| San | 420 min | 390–465 min |
| Body Battery | 72 | 57–86 |
| Noćni HRV | 66 ms | 60–72 ms |
| Puls u mirovanju | 44 bpm | 40–48 bpm |

- **Danas.** San, HRV i puls u mirovanju imaju vodoravnu skalu s rasponom, medijanom i odabranom vrijednošću. Energija koristi stvarni razmak u minutama između prvog i posljednjeg retka uzoraka u primjeru. Početni odabir vraća se na zadnje dostupno mjerenje energije.
- **7, 28 ili 90 dana.** Razdoblje završava odabranim datumom. Graf prikazuje osjenčani raspon, isprekidanu crtu medijana i mjerenja. Prosjek je zbroj dostupnih vrijednosti podijeljen njihovim brojem. Zasebno se vidi broj dana s podacima. Kod višednevnog pregleda energije svaku dnevnu točku predstavlja zadnji uzorak.
- **Odabir točke.** Datum ili vrijeme, vrijednost i razlika prema medijanu mijenjaju se zajedno. Za praznu točku vidi se „Nema mjerenja”. Graf prekida liniju na praznom zapisu i kod razmaka većeg od 15 minuta unutar dana. Ako je cijelo razdoblje prazno, ostaju obavijest i redovi osobne baze.
- **Podrijetlo baze.** `data.js → makeScenario()` generira 61 stariji dan, 28 prethodnih dana i odabrani dan. Medijani su zadani u `s.base`, a granice su zapisane u `health.js` i `base.js → levelTag()`. Promjena trajanja grafikona ne preračunava referentni raspon. U aplikaciji treba koristiti jedinstven izvor osobne baze s datumom izračuna i brojem valjanih dana.

### 4.3. Tijek dana i izbor uzorka

`flow.js → mountFlow()` čita `samples[]` s poljima `m` (minuta u danu), `bb`, `hr` i `stress`. Zadržava redove od ponoći do vremena prikazanog u scenariju. Za odabir vremena dovoljan je jedan valjan pokazatelj u retku. Nedostupna vrijednost drugog pokazatelja ostaje označena crticom.

| Dio prikaza | Ponašanje |
|---|---|
| Prekidači serija | Početno je uključena prva dostupna serija redom Body Battery, puls, stres. Mogu se uključiti sve tri. Zadnja uključena ostaje vidljiva. Nedostupna serija ima onemogućen gumb. |
| Osi i boje | Zajednička vremenska os proteže se od 00 do 24 h, s oznakama svakih šest sati. Energija je ljubičasta, puls ružičast, stres narančast. Energija i stres koriste 0–100. Gornja granica pulsa je najmanje 180 bpm, odnosno veći maksimum zaokružen naviše na višekratnik od 20. |
| Crtanje | Svaka serija ima vlastiti SVG i okomitu skalu. Jedna serija dobiva viši prikaz, više serija stoji jedna ispod druge. Površina ispod linije ima gradijent. Samostalni uzorak prikazuje se točkom. Aktivnosti su označene okomitim pojasevima. |
| Očitavanje | Početno je odabran zadnji raspoloživ redak. Odabir pomiče zajednički pokazivač i osvježava brojeve svih triju gumba. Pri jednakom vremenskom razmaku pobjeđuje raniji redak kronološki uređenog niza. Gumb uz naslov vraća zadnji uzorak i zatvara odabrani događaj. |
| Prekidi | Svaka linija prekida se zasebno na praznoj vrijednosti ili razmaku duljem od 15 min. Opća obavijest pojavljuje se kod oznake `partial` ili razmaka duljeg od 15 min između redaka s barem jednom valjanom vrijednošću. |

Oba veća grafikona podržavaju klik, dodir i vodoravno povlačenje uz Pointer Events i `setPointerCapture()`. CSS `touch-action: pan-y` ostavlja okomito pomicanje stranice. Grafovi su dostupni tipkovnicom preko `role="slider"`, imaju tekstualni opis odabrane vrijednosti u `aria-valuetext` te početak i kraj raspona. Strelice pomiču odabir za jedan zapis. Home i End skaču na krajeve. Page Up i Page Down pomiču ga za četiri uzorka u Tijeku dana ili sedam položaja u povijesti. Povijest ima i zasebne gumbe za prethodno i sljedeće mjerenje.

### 4.4. Događaji, usporedba i Analiza trčanja

`data.js` gradi kronološki popis završenih događaja. Svaki ima `id`, `kind`, početak `m`, naslov i opis. Ovisno o vrsti može imati završetak `end` u minutama dana, trajanje `duration` u sekundama, udaljenost `km`, prosječni puls `hr` i potrošnju `cal`. Noćni san na grafu počinje u ponoć, u popisu nosi vrijeme buđenja, a opis zadržava cijelo trajanje sna.

- Popis ima filtre **Sve, Aktivnosti, Odmor, Unosi**. Nezastupljene skupine su onemogućene. Filtriranje koje izostavlja aktivan događaj zatvara njegov detalj.
- Trčanje, bicikl i hodanje imaju prečace ispod grafa. Odabir aktivira isti zapis na popisu, označava vremenski pojas i otvara detalje. Ponovni odabir ili zatvaranje detalja vraća zadnje mjerenje.
- Usporedba **Prije / Tijekom / Poslije** uzima posljednji dostupan redak do 30 minuta prije početka, redak najbliži sredini unutar aktivnosti i prvi dostupan redak do 30 minuta nakon završetka. Odabir stupca pomiče pokazivač. Svaki stupac prikazuje pojedinačni uzorak. Prosjek aktivnosti prikazuje se zasebno u analizi.
- Za ostale događaje detalj traži najbliži zapis unutar ±30 minuta. Za san polazi od buđenja. Pokazivač na glavnom grafu može skočiti i dalje jer njegova pretraga nema vremensko ograničenje. Pri implementaciji treba jasno prikazati razliku vremena kad nedostaje blizak uzorak.
- `tracks.js → mountTracks()` dodaje početno sklopljene oznake za san i odmor, aktivnosti, obroke, vodu i suplemente. Svaki red ima zaseban prekidač. Odabir oznake postavlja filtar na „Sve” i aktivira događaj na popisu. Obroci, voda i suplementi ostaju informativni zapisi. Upravljanje unosima pripada tabu Prehrana.

`details.js → openAnalysis()` prikazuje datum i vrijeme trčanja, udaljenost, trajanje, zaokruženi tempo u sekundama po kilometru, prosječni puls, potrošnju, usporedbu s planom i prolaze. Sedam kilometarskih prolaza i završnih 0,22 km unaprijed su zadani za ogledno trčanje od 7,22 km. Ocjena napora (RPE) ima izbor „Bez ocjene” ili 1–10 i ostaje u memoriji scenarija. Povratak u Tijek dana bira prvi sportski prečac. **U aplikaciji treba prenijeti identifikator odabrane aktivnosti** u oba smjera te po njemu dohvatiti prolaze, ocjenu i stvarni odnos prema planu.

### 4.5. Aktivnost i ciljevi, mjerenja dana i zone pulsa

`aside.js → mountAside()` crta tri koncentrična SVG prstena za dnevne korake (10.000), dnevnu vodu (2.500 ml) i intenzitet kroz sedam dana (150 min). Odabir prstena ili pripadajućeg gumba mijenja opis i središnji postotak. Zadani odabir su koraci. Postotak je `round(100 × vrijednost / cilj)`. Ispuna staje na 100 %, a broj može biti veći. Opis prikazuje razliku do cilja, potvrdu ostvarenja ili nedostupnost mjerenja. Aktivne kalorije u kcal zaseban su podatak.

| Podkartica | Sadržaj i postupak |
|---|---|
| San | Početno otvorena. Duboki san iznosi zaokruženih 18 % trajanja, REM 23 %, a lagani san ostatak. Prikazuje buđenje i poveznicu na trend sna. Iste ogledne udjele koristi dijalog iz 4.2. |
| Oporavak | Noćni HRV, puls u mirovanju, zaokruženi aritmetički prosjek dostupnih uzoraka stresa te zadnja vrijednost Body Battery. „Osobna baza” otvara povijest HRV-a. |
| Kretanje | Koraci, aktivne kalorije, voda i intenzitet u sedam dana. „Tijek energije” otvara povijest Body Battery. |
| Zone pulsa | Izbor „Danas” ili „7 dana”. Za Z1–Z5 prikazuje trajanje u minutama i sekundama, udio u ukupnom trajanju te ukupan zbroj. Razlikuje dan bez aktivnosti od nedostupnog zapisa. |

**Ograničenje simulacije zona.** Funkcija `zones()` zbraja unaprijed zadane sekunde po zonama za trčanje `[90, 840, 1240, 150, 0]`, hodanje `[1260, 660, 0, 0, 0]` i bicikl `[180, 720, 330, 0, 0]`. Za sedam dana dodaje još `[16, 39, 37, 8, 2]` minuta. Dodatak od 102 min razlikuje se od 90 min 40 s ranijih aktivnosti u `week.js`. Za integraciju treba uspoređivati iste aktivnosti i datume, evidentirati pokrivenost mjerenja po zonama te koristiti izvorne faze sna i stvarne ciljeve korisnika.

### 4.6. Trenažno opterećenje i vremenska prognoza

**Trenažno opterećenje.** `app.js → render()` prikazuje status, akutno i kronično opterećenje, njihov omjer ACWR te broj trčanja i kilometre u posljednjih sedam dana. Gumb „Detalji” otvara iste podatke uz objašnjenje obuhvata. Promjena razdoblja kalendara ne mijenja ovu karticu.

| Uvjet u primjeru | Status | Akutno / kronično | ACWR | Trčanja i kilometri |
|---|---|---|---:|---|
| Danas postoji trčanje | Produktivan | 587 / 636 | 0,92 | 3 · 18,6 km |
| Danas nema trčanja | Održavanje forme | 512 / 636 | 0,81 | 2 · 11,38 km |

Samo se omjer računa iz prikazanih iznosa. Ostalo su zadane kombinacije. U aplikaciji treba povezati dostupni status i opterećenja s njihovim datumom, uskladiti trčanja s kalendarom te izostaviti izračun omjera ako nazivnik nedostaje ili je nula.

**Vremenska prognoza.** `aside.js → forecast()` prikazuje Bjelovar, vrijeme, temperaturu i osjet u °C, vjetar i udare u km/h, vjerojatnost oborina i vlagu u postocima. Osam gumba pokriva termine od 00 do 21 h u koracima od tri sata. „Sada” vraća vrijeme scenarija. Za sutra gumb „Termin treninga” vraća 09:00. Odabir termina u ovoj kartici mijenja samo lokalni prikaz prognoze.

`data.js → weatherAt()` stvara ogledne brojeve iz kosinusne funkcije sata i pomaka datuma. Osjet je dva stupnja niži od temperature. Za stvarni prikaz treba uskladiti lokaciju, vremensku zonu, termin i jedinice s planom treninga te posebno obraditi zastarjelu i nedostupnu prognozu.

### 4.7. Dostupnost i provjere pri integraciji

| Stanje | Što korisnik dobiva u prototipu |
|---|---|
| Djelomični zapisi | Uzorci svakih 15 min imaju prazninu od 04:30 do 06:15 uključivo i završavaju valjanim zapisom u 10:15. HRV, voda, aktivne kalorije i intenzitet nedostaju. Tjedne zone izostavljaju današnja mjerenja. Kartica opterećenja je izostavljena. |
| Dan bez mjerenja | Prazni pokazatelji i obavijesti za mjerenja i događaje. Povijest sna i drugih dostupnih serija ostaje otvoriva. Ciljevi, mjerenja dana i opterećenje izostaju. Prognoza ostaje. |
| Budući dan | Prognoza i sutrašnji raspored dostupni su bez trake pokazatelja, dnevnog grafa, ciljeva, mjerenja ili opterećenja. |
| Nedostaje pojedinačna vrijednost | Crtica označava nedostupnost. Stres u oglednim aktivnostima namjerno nedostaje, dok energija i puls mogu ostati dostupni. |

Za stvarne podatke treba provjeriti različite učestalosti uzorkovanja, zapise preko ponoći, promjene sata u zoni `Europe/Zagreb`, dvostruke oznake vremena i djelomične zapise po izvoru. Prototip pozicionira točke na osi od točno 1.440 minuta i koristi prag prekida od 15 minuta. Te pretpostavke treba potvrditi zasebno za svaku seriju. Vrijednost nula, nepoznata vrijednost i potvrđena odsutnost aktivnosti trebaju ostati tri različita stanja.

<a id="prikaz" name="prikaz"></a>

## 5. Prilagodba, navigacija, izgled i pristupačnost

### 5.1. Raspored kartica

`prefs.js → catalogCards` definira osam ključeva, odgovarajuće ikone te duge i kratke nazive. `layout.js → assemble` omata dostupne elemente u `[data-card]` i dodaje gumb s `aria-expanded` i `aria-controls`. `arrange` primjenjuje odabrani redoslijed. U prototipu se već izrađeni elementi premještaju zajedno s pripadajućim događajima.

- Na računalu sažetak i plan čine par sa širim sažetkom. Kalendar presijeca red i dobiva punu širinu. Ostali se elementi u pravilu slažu u parove. Ako iza Tijeka dana ostaju samo pomoćne kartice, one zauzimaju desni stupac. Kod promijenjenog redoslijeda ili sklapanja moguće su kartice preko cijele širine.
- Na širini do 999 px koristi se profil `mobile` i jedan stupac. Od 1000 px koristi se `desktop`. Odluka ovisi o širini prozora. Tablet može prijeći iz jednoga profila u drugi. Promjenu detektira `matchMedia`.
- **Sklopljena kartica** ostaje na svojem mjestu kao gumb s nazivom i ikonom. **Skrivena kartica** izostaje iz rasporeda i glavnih prečaca. **Nedostupna kartica** nije izrađena za to stanje dana. To su tri zasebna stanja.
- Postavke ne dopuštaju skrivanje svih osam kartica. Ako su na nekom danu dostupne samo skrivene kartice, ostaje poruka i gumb za prilagodbu. Trenutačno otvaranje preko „Više” ne briše odabir skrivenih kartica.
- Prilikom ugradnje koristiti stabilne Svelte ključeve. Očuvati fokus, uređivani tekst, otvoreni trening i izbor serija ako promjena širine ili osvježenje ne mijenja korisnikov zadatak.

### 5.2. Uređivanje i pohrana postavki

`#customize` otvara „Prilagodi Pregled”. Na malom zaslonu ostaje ikona s pristupačnim nazivom. Postavke se uređuju na kopiji oba profila. Moguće je na računalu pripremiti mobilni prikaz i obratno. Pri uređivanju drugog profila prikazana je obavijest. Spremanje potvrđuje kopiju. Zatvaranje bez spremanja odbacuje izmjene.

| Područje | Dostupne radnje |
|---|---|
| Računalo / Mobitel | Odaberi profil koji uređuješ. Prikaz stranice i dalje ovisi o širini. |
| Prošireno / Kompaktno | Smanji razmake, visine i dopunski tekst, uz zadržavanje glavnih vrijednosti i otvaranja detalja. |
| Kartice | Povuci mišem ili koristi strelice za jedan korak. Prekidačem prikaži ili sakrij. Krajnja strelica na početku i kraju popisa je onemogućena. |
| Pokazatelji | Odaberi jedan do četiri od sedam i poredaj ih. Kod pokušaja uključivanja petog dobiva se objašnjenje. Zadnji uključeni ne može se isključiti. |
| Prikaz | Zadano razdoblje za četiri povijesna pokazatelja, pamćenje sklopljenih kartica, sklopljena navigacija i smanjenje animacija. |
| Vrati zadano | Vraća uređivani profil u nacrtu. Promjena stupa na snagu nakon „Spremi”. |

**Postojeći ključ ogledne datoteke** je `performance-studio.pregled.25.layout`. Vrijednost je JSON objekt s ključevima `desktop` i `mobile`. Oba imaju sljedeću početnu strukturu.

```json
{
  "order": ["sazetak", "trening", "tjedan", "tijek", "ciljevi", "mjerenja", "vrijeme", "opterecenje"],
  "hidden": [],
  "metrics": ["sleep", "bb", "hrv", "rhr"],
  "density": "standard",
  "days": 1,
  "folded": false,
  "collapsed": [],
  "remember": true,
  "reduce": false
}
```

`sanitize` uklanja nepoznate i ponovljene ključeve te u redoslijed dodaje izostavljene poznate kartice. Neprihvatljiv popis pokazatelja vraća na zadane. Dopuštena su razdoblja 1, 7, 28 i 90 te gustoće `standard` i `compact`. Oštećeni JSON vraća početni raspored. Ako je pohrana blokirana, postavke vrijede do ponovnog učitavanja. Postavke spremljene pod lokalnom HTML datotekom ne treba očekivati na adresi web-aplikacije.

| Podatak | Životni vijek u prototipu |
|---|---|
| Profili rasporeda i izbor pokazatelja | `localStorage` kad je dostupan, zajednički svim scenarijima određenog profila |
| Sklopljene kartice | Pamte se ako je `remember=true`. Inače se prazne pri ponovnom sastavljanju prikaza. |
| Donja navigacija | `folded` se sprema po profilu i kad je pamćenje sklopljenih kartica isključeno. |
| `journal`, `rpe`, `starts`, `confirmed`, `weekRange` | U memoriji istog scenarija. Ostaju pri prebacivanju među primjerima, gube se učitavanjem dokumenta iznova. |
| Privremeno otkrivene kartice, odabrana dionica, graf i filtri | Lokalno stanje prikaza. Ponovna montaža može ga resetirati. |

Za aplikaciju verzionirati format, odvojiti korisničke profile ako se uređaj dijeli i podržati dodavanje novih kartica bez gubitka starog redoslijeda. U podatke o rasporedu ne spremati dnevnik, identifikatore aktivnosti, uzorke ili podatke računa.

### 5.3. Navigacija i dijalozi

`navigateDock` prikazuje „Pregled” za vrh stranice, vidljive prečace „Trening”, „Tjedan” i „Tijek dana” te „Više”. Za budući datum „Sutra” zamjenjuje „Tijek dana”. `#dock-toggle` sklapa navigaciju u gumb „Izbornik”. `openIndex` nudi sve dostupne kartice, upute i prilagodbu.

`jump` može privremeno vratiti skrivenu karticu, proširiti sklopljenu, pomaknuti je u vidljivo područje i označiti odredište s `aria-current`. `revealPlan` zatvara dijalog dana, otvara trening i bira odgovarajući plan. Isticanje prati naredbe navigacije. U prototipu nema automatskog prepoznavanja aktivne kartice pri svakom ručnom pomicanju.

**Popis sadržaja zajedničkog dijaloga** obuhvaća odabir scenarija, upute, sve kartice, postavke, izvore i svježinu, objašnjenje sažetka, dnevnik, trendove, pojedinačne detalje koraka, pulsa i stresa, izvorne upute Runna, raspored treninga, probni termin, analizu trčanja, pregled dana, objašnjenje tjednih zbrojeva i detalje opterećenja. Detalji događaja i dionice otvaraju se u samoj kartici.

`base.js → openSheet` ponovno koristi jedan `#sheet` s naslovom `#modal-heading` i tijelom `#sheet-body`. Otvaranje drugog sadržaja zamjenjuje prethodni. Zatvaranje je moguće gumbom, tipkom Escape i klikom izvan okvira. `#toast` prikazuje obavijest oko 2,85 s. `#announce` objavljuje promjenu scenarija. U aplikaciji definirati povratak nakon prelaska kroz više detalja i zaštititi nespremljeni obrazac kod promjene datuma.

### 5.4. Vizualni sustav

| Element | Parametri iz CSS-a prototipa |
|---|---|
| Osnova | Tamna tema. Pozadina `#081115`, ploha `#101e26`, tekst `#f1f8fb`, pomoćni tekst `#a9c0ca`, obrub `#2b404a`. Pozadina ima suptilne gradijente. |
| Naglasci | Mint `#89eaca` za odabir, ljubičasta `#c7b5ff` za energiju i lime `#caf88c` za plan. Kalendar razlikuje ostvareno, plan, drugi sport i neizvjesnost i ikonama ili opisom. |
| Tipografija | Segoe UI Variable, Segoe UI, system-ui, sans-serif. Osnovno 15 px, prored 1,45. Glavni naslov 29–43 px na širem zaslonu. Brojke koriste `tabular-nums`. |
| Okvir | Najveća širina 1516 px, vodoravni rubovi 16–36 px prije mobilnih prilagodbi. Vodeći stupci 1,38 prema 1. Razmak 14–22 px, unutarnji rub kartice 18–26 px i polumjer 21 px. |
| Kompaktno | Osnovni razmak 12 px, unutarnji rub 15 px, polumjer 16 px. Skriven je dodatni opis pokazatelja. Ilustracija i tjedne pločice su niže. |
| Prilagodljivost | Prijelom profila 999/1000 px. Do 700 px mijenjaju se zaglavlje, gumbi, dijalozi i navigacija. Dodatna pravila pokrivaju uske zaslone do 320 px. |
| Širina kartice | Kalendar 1060/890/700/490/320 px, sažetak 670/520 px, plan 410/315 px, tok 450/350 px, trendovi 570/350 px, pomoćne kartice 415/350 px. Pravila `@container` ovise o prostoru same kartice. |
| Dijalozi i traka | Glavni dijalog do 760 px i 90 dvh, postavke do 650 px. Na mobitelu prozor koristi do 92 dvh. Ljepljivo zaglavlje i donji red postavki čuvaju dostupnost radnji. Donja navigacija uvažava `safe-area-inset-bottom`. |

Prilikom prijenosa koristiti postojeće tokene teme aplikacije gdje god se mogu preslikati. Globalni selektori prototipa poput `body`, `.card`, `button` i `#dock` zahvatili bi i druge tabove. Stilove ograničiti na korijen novog Pregleda. Ujednačiti semantiku boja ili uvijek označiti seriju tekstom. Primjerice, Body Battery je mint u traci sažetka i ljubičast u Tijeku dana.

### 5.5. Tipkovnica, dodir i pristupačnost

- Prekidači imaju `role="switch"` i `aria-checked`. Odabiri koriste `aria-pressed`, sklopivi dijelovi `aria-expanded`, aktualni dan `aria-current="date"`. Čuvati vidljivi fokus i nazive gumba bez teksta.
- Oba grafa reagiraju na pritisak i povlačenje pokazivača. Strelice pomiču jednu točku, Home i End vode na krajeve. Page Up i Page Down pomiču za četiri uzorka u Tijeku dana ili sedam redaka u povijesti. Tipke grafa ne mijenjaju dan.
- Poštovati postavku `prefers-reduced-motion` i korisnički izbor smanjenih animacija. Provjeriti da se sva značenja mogu razaznati bez boje i da su vrijednosti grafikona dostupne i kao tekst.
- Testirati vraćanje fokusa po zatvaranju, odabir bez povlačenja, dodir rukom, povećanje teksta na 200 %, pomicanje iznad fiksne trake, sužavanje zaslona s otvorenim obrascem i čitač zaslona. Mali gumbi za sklapanje i pomicanje traže posebnu provjeru na dodir. To su kriteriji za provjeru, bez tvrdnje o formalnoj sukladnosti.

<a id="scenariji" name="scenariji"></a>

## 6. Svih 15 scenarija s kontrolnim vrijednostima

Brojčani primjeri u ovoj sekciji očitani su iz generiranog HTML-a s datumom 13. prosinca 2026. u Zagrebu i početnim postavkama. Svaki je red zasebna simulacija. Podaci iz susjednih redaka ne čine jednu korisnikovu povijest. Vrijeme u tablici označava sat scenarija, a oznaka „Sutra” 14. prosinca. Isti datum može se odabrati s različitim simuliranim stanjem samo u demonstracijskom prikazu.

### 6.1. Provjera ponašanja

| Br. | Naziv | Vrijeme | Početni naslov | Broj kartica | Radnja i očekivanje |
|---|---|---|---|---:|---|
| 01 | Jutro nakon dobrog sna | 07:15 | 7 h 48 min sna | 8 | Provjeri san 48 min dulji od baze i otvori trend. |
| 02 | Kraći san | 07:15 | 1 h 42 min manje sna | 8 | Otvori 7, 28 i 90 dana te provjeri odstupanje −102 min. |
| 03 | Odstupanje od baze | 07:45 | HRV i puls izvan raspona | 8 | Pokaži HRV −14 ms, puls +7 bpm i potvrđeni odmor. |
| 04 | Lagano trčanje | 12:00 | 7 km u 17 sati | 8 | Otvori 7 km u 17:00 i zatim raspored. |
| 05 | Intervalni trening | 14:00 | Danas su na redu intervali | 8 | Odaberi središnju dionicu i sva četiri ponavljanja u izvornim uputama. |
| 06 | Dugo trčanje | 08:00 | Jutro za 20 km | 8 | Provjeri omjer 5/10/5 km i prognozu od 09:00 do 11:00. |
| 07 | Neposredno prije treninga | 17:05 | Još 25 min do intervala | 8 | Pomakni probni termin na 19:00. Izvornih 17:30 i odbrojavanje ostaju. |
| 08 | Nakon treninga | 08:30 | 7,22 km za 38 min 40 s | 8 | Usporedi +220 m s planom. Otvori analizu i RPE. |
| 09 | Više aktivnosti | 16:30 | Trčanje i sobni bicikl | 8 | Uključi puls i stres, odaberi trčanje u 07:30 pa bicikl u 14:20. |
| 10 | Dan odmora | 15:45 | Danas nema treninga | 8 | Uključi 32 min šetnje samo u trajanje. Otvori sutrašnjih 20 km. |
| 11 | Večernji sažetak | 21:45 | Dan završen sa 7,22 km | 8 | Provjeri večernju ilustraciju, cilj koraka i privremeni dnevnik. |
| 12 | Nepotpuni Garmin podaci | 14:30 | Nedostaje dio zapisa | 7 | Provjeri rupu u grafu i zadnji uzorak u 10:15. Nema izmišljene izvedbe. |
| 13 | Bez mjerenja | 13:35 | Nema podataka za ovaj dan | 5 | Otvori stariju povijest sna i dnevnik uz nepoznat raspored. |
| 14 | Sutrašnji plan | Sutra | 20 km u tri dionice | 5 | Otvori sutrašnji trening i uvjete. Ne nuditi upis, završenu aktivnost ni današnja mjerenja za sutra. |
| 15 | Promijenjen plan | 11:15 | Plan je promijenjen | 8 | Poveži trčanje s 10 km. Provjeri promjenu svih sažetaka pa poništi. |

U 12 nedostaje opterećenje. U 13 ostaju sažetak, plan s objašnjenjem nedostupnosti, tjedan, prazan Tijek dana s poveznicom na povijest te prognoza. U 14 ostaju sažetak budućeg dana, plan, tjedan, sutrašnji raspored i prognoza.

### 6.2. Ulazne i izvedene vrijednosti sažetka

BB je zadnja valjana vrijednost Body Battery. Stupac „Zadnje” označava vrijeme te vrijednosti. RHR je puls u mirovanju. „Valjano / redaka” broji valjane uzorke energije i sve retke u `samples` uključujući prazne retke. U oglednim podacima uzorci su u razmaku od 15 minuta.

| Br. | San | Ocjena / 100 | BB / 100 | Zadnje | HRV (ms) | RHR (bpm) | Valjano / redaka |
|---|---|---:|---:|---|---:|---:|---|
| 01 | 7 h 48 min | 94 | 95 | 07:15 | 69 | 42 | 30 / 30 |
| 02 | 5 h 18 min | 58 | 62 | 07:15 | 57 | 47 | 30 / 30 |
| 03 | 6 h 6 min | 68 | 55 | 07:45 | 52 | 51 | 32 / 32 |
| 04 | 7 h 2 min | 84 | 78 | 12:00 | 65 | 44 | 49 / 49 |
| 05 | 7 h 14 min | 88 | 79 | 14:00 | 68 | 43 | 57 / 57 |
| 06 | 7 h 36 min | 91 | 90 | 08:00 | 67 | 43 | 33 / 33 |
| 07 | 7 h 14 min | 88 | 61 | 17:00 | 68 | 43 | 69 / 69 |
| 08 | 6 h 53 min | 85 | 73 | 08:30 | 64 | 43 | 35 / 35 |
| 09 | 6 h 53 min | 85 | 54 | 16:30 | 64 | 43 | 67 / 67 |
| 10 | 7 h 55 min | 93 | 83 | 15:45 | 71 | 41 | 64 / 64 |
| 11 | 6 h 53 min | 85 | 50 | 21:45 | 64 | 43 | 88 / 88 |
| 12 | 6 h 38 min | 78 | 80 | 10:15 | — | 46 | 34 / 59 |
| 13 | — | — | — | — | — | — | 0 / 0 |
| 14 | — | — | — | — | — | — | 0 / 0 |
| 15 | 6 h 53 min | 85 | 65 | 11:15 | 64 | 43 | 46 / 46 |

### 6.3. Aktivnost i raspored

„Događaji” broji sve stavke u `s.events`, uključujući san i kontekst. To je različito od broja sportskih zapisa. U rasporedu je `D` datum scenarija, a svaki par prikazuje pomak dana i planiranu kilometražu. Za 14 je D već sutra. Crtica označava nedostupnu vrijednost.

| Br. | Koraci | Voda (ml) | Aktivne kcal | Intenzitet 7 d (min) | Događaji | Sport na D | Raspored s udaljenostima u km |
|---|---:|---:|---:|---:|---:|---|---|
| 01 | 450 | 250 | 42 | 14 | 4 | nema | D → 7 · D+2 → 8 · D+4 → 20 |
| 02 | 375 | 250 | 33 | 11 | 4 | nema | D → 7 · D+2 → 8 · D+4 → 20 |
| 03 | 619 | 300 | 51 | 17 | 5 | nema | D+1 → 20 · D+3 → 7 · D+5 → 8 |
| 04 | 4804 | 1050 | 243 | 79 | 6 | nema | D → 7 · D+2 → 8 · D+4 → 20 |
| 05 | 5482 | 1350 | 309 | 83 | 9 | nema | D → 8 · D+2 → 7 · D+4 → 20 |
| 06 | 1208 | 500 | 83 | 64 | 5 | nema | D → 20 · D+2 → 7 · D+4 → 8 |
| 07 | 6283 | 1750 | 381 | 83 | 12 | nema | D → 8 · D+2 → 7 · D+4 → 20 |
| 08 | 9280 | 750 | 502 | 102 | 6 | trčanje | D → 7 · D+1 → 20 · D+3 → 7 · D+5 → 8 |
| 09 | 11048 | 1850 | 734 | 120 | 13 | trčanje, bicikl | D → 7 · D+1 → 20 · D+3 → 7 · D+5 → 8 |
| 10 | 4200 | 1450 | 218 | 87 | 12 | šetnja | D+1 → 20 · D+3 → 7 · D+5 → 8 |
| 11 | 13265 | 2300 | 821 | 102 | 15 | trčanje | D → 7 · D+1 → 20 · D+3 → 7 · D+5 → 8 |
| 12 | 3810 | — | — | — | 5 | — | D → 7 · D+1 → 20 · D+3 → 7 · D+5 → 8 |
| 13 | — | — | — | — | 0 | — | — |
| 14 | — | — | — | — | 0 | — | D → 20 · D+2 → 7 · D+4 → 8 |
| 15 | 9750 | 950 | 556 | 102 | 7 | trčanje | D → 10 · D+1 → 20 · D+3 → 7 · D+5 → 8 |

### 6.4. Očekivani tjedni zbrojevi prije izmjena

Prvih pet brojčanih stupaca očitano je u „Zadnjih 7 dana”. Posljednji je očitan nakon promjene na „Sljedećih 7 dana”. Za odabranu nedjelju „Ovaj tjedan” daje isti raspon kao „Zadnjih 7 dana”. Ta se jednakost ne smije ugraditi u logiku.

| Br. | Planirano | Otrčano | Preostalo | Po planu | Sve aktivnosti | Plan od sutra za 7 dana |
|---|---:|---:|---:|---|---|---:|
| 01 | 18 km | 11,38 km | 7 km | 2 / 3 | 1 h 30 min 40 s | 28 km |
| 02 | 18 km | 11,38 km | 7 km | 2 / 3 | 1 h 30 min 40 s | 28 km |
| 03 | 11 km | 11,38 km | 0 km | 2 / 2 | 1 h 30 min 40 s | 35 km |
| 04 | 18 km | 11,38 km | 7 km | 2 / 3 | 1 h 30 min 40 s | 28 km |
| 05 | 19 km | 11,38 km | 8 km | 2 / 3 | 1 h 30 min 40 s | 27 km |
| 06 | 31 km | 11,38 km | 20 km | 2 / 3 | 1 h 30 min 40 s | 15 km |
| 07 | 19 km | 11,38 km | 8 km | 2 / 3 | 1 h 30 min 40 s | 27 km |
| 08 | 18 km | 18,6 km | 0 km | 3 / 3 | 2 h 9 min 20 s | 35 km |
| 09 | 18 km | 18,6 km | 0 km | 3 / 3 | 2 h 29 min 50 s | 35 km |
| 10 | 11 km | 11,38 km | 0 km | 2 / 2 | 2 h 2 min 40 s | 35 km |
| 11 | 18 km | 18,6 km | 0 km | 3 / 3 | 2 h 9 min 20 s | 35 km |
| 12 | 18 km | 11,38 km | — | — | 1 h 30 min 40 s | 35 km |
| 13 | — | 11,38 km | — | — | 1 h 30 min 40 s | — |
| 14 | 11 km | 11,38 km | 0 km | 2 / 2 | 1 h 30 min 40 s | 35 km |
| 15 | 21 km | 18,6 km | — | — | 2 h 9 min 20 s | 35 km |

U 12 i 13 povijesni zapisi ostaju vidljivi uz upozorenje o pokrivenosti. Za 14 zadnjih sedam dana završava danas, dok je trening od 20 km u sljedećem prozoru. U 15 nakon potvrde treba dobiti **21 km planirano, 18,6 km otrčano, 2,78 km preostalo, 2 / 3 ostvarena i 2 h 9 min 20 s trajanja**. Razlika između ukupno planiranog i ostvarenog iznosi 2,4 km. Preostalo po pojedinim treninzima iznosi 2,78 km jer prethodnih 380 m viška ne smanjuje udaljenost trećeg treninga.

<a id="sucelje" name="sucelje"></a>

## 7. Postojeća aplikacija i integracijske točke sučelja

**Polazište je lokalna radna kopija** grane `codex/overview-integrity-v3` na osnovi `2ace9ac`. Prije implementacije popisati koje lokalne izmjene i nove datoteke ulaze u razvojnu verziju.

Sve putanje koje počinju s `overview/`, `analytics/`, `legacy/` ili `lib/` u ovom poglavlju relativne su prema `frontend/src/`.

### 7.1. Kako prikaz nastaje

1. `frontend/src/startup.ts` određuje današnji datum u Zagrebu preko `zagrebToday()`. Pri uobičajenom ulasku pokreće `getDashboard` paralelno s učitavanjem glavnog modula i `legacy/dashboard.ts`. Pri ulasku izravno u Prehranu oznaka `data-daily-entry` usmjerava pokretanje na njezin modul i odgađa dnevni dohvat Pregleda.
2. `frontend/src/main.ts → mountDashboard` postavlja `#date`, pokreće `watchDashboardDay`, montira `App.svelte` na `#connectivity-root` i poziva `initializeDashboardViews()`. Funkcija `openDashboard` predaje započeti zahtjev funkciji `startLegacyDashboard`. Ako se tijekom učitavanja promijeni datum, prethodni zahtjev može biti prekinut.
3. `lib/dashboardViews.ts` od postojećih čvorova gradi panele za Pregled, Trening & Load, Prehranu i Laboratorij. Aktivni modul objavljuje kroz `main.shell.dataset.activeView` i događaj `dashboard:navigation`.
4. `legacy/dashboard.ts` registrira `whenDashboardView("overview", mountOverview)`. Pri prvom otvaranju Pregleda funkcija `overview/mount.ts → mountOverview` stvara `#day-studio` u `#overview-today` i montira `Overview.svelte`. Učitavanje stvarnih dnevnih vrijednosti zaseban je korak.
5. `legacy/dashboard.ts → load → present → renderOverview` popunjava postojeće dijelove stranice i objavljuje `daily.set({payload, today, movement, calories, insight})`. Tek kada je `daily` popunjen, `Overview.svelte` izračunava `overviewHealth`. U konceptnom prikazu `DayView.svelte` iz izvornog odgovora i arhive izvodi `overviewTraining`. Blok `{#key date}` pri promjeni datuma ponovno stvara sadržaj dana.

**Posljedica za prijenos V2.5.** Naslov, sažetak i nekoliko postojećih prikaza još ovise o zajedničkom postupku koji upisuje podatke u DOM. Primjerice, `renderHealthOverview` vraća podatke za `insight` i ažurira stare elemente. Prije uklanjanja tih elemenata izdvojiti izračun u funkciju bez upisa u DOM. U suprotnom dohvat može uspjeti, a prikaz se prekinuti prije `daily.set`.

### 7.2. Koji se prikaz danas bira

`overview/day.ts → chosenConcept()` čita parametar `pregled`, a kad ga nema koristi `document.documentElement.dataset.overviewPreview`. Poznate su samo tri vrijednosti.

| Odabir | Ponašanje radne kopije |
|---|---|
| Bez valjanog koncepta | Zadržava se postojeći redoslijed. Iza sažetka pojavljuju se sklopljena „Još mjerenja” s poveznicama na A, B i C za danas i prošle dane. |
| `?pregled=dan` | A, Moj dan. U prvom su redu ilustrirani uvid i pokazatelji. Slijede plan, prognoza, opterećenje, aktivnosti, ciljevi i energija. |
| `?pregled=tijek` | B, Tijek dana. Noć, aktivnosti i plan prikazuju se kronološki uz ostale kartice. |
| `?pregled=trening` | C, Trening. Plan, uvjeti, izvedba i opterećenje imaju prednost. |
| Budući datum u jednom od koncepata | Prikazuju se obavijest o nedostupnim mjerenjima, plan za dan i dostupna prognoza. |

U načinu A/B/C `mountOverview` umeće novi prikaz na početak. Stare cjeline `#overview-hero`, `#activity-goals` i `#training-plan` omata elementima `details` i čuva njihove identifikatore i događaje. Promjena koncepta unutar istog dokumenta koristi `history.replaceState` i zadržava datum. **V2.5 još nije registriran u tom odabiru.** Za postupno uvođenje predlaže se zasebna zastavica koja istodobno upravlja rasporedom, prečacima i potrebnim dohvatima. Zadržati mogućnost vraćanja postojećeg prikaza dok se ne potvrdi potpuna pokrivenost.

### 7.3. Što se može ponovno upotrijebiti

| Cjelina | Postojeći kod i njegova odgovornost | Prilagodba za V2.5 |
|---|---|---|
| Dnevni sažetak | `overview/DayView.svelte`, `Ridge.svelte` i `Mark.svelte` daju strukturu, ilustraciju i ikone. `renderHealthOverview` računa uvid i koristi osobne reference. | Izdvojiti odluku o tekstu i fazi dana iz prikaza. Prikazati izvor i vrijeme relevantnog uzorka odvojeno od vremena dohvata. |
| Pokazatelji | `overview/Signals.svelte` daje četiri postojeća pokazatelja. `day.ts → trend` poravnava sedam kalendarskih dana. Body Battery koristi uzorke tijekom dana. | Dodati izbor i redoslijed, te zasebne prikaze za korake, zadnji puls i stres. Za dulja razdoblja provjeriti pokrivenost serija u `analytics/HealthHistory.svelte` i osobnoj bazi. |
| Runna i izvedba | `overview/Plan.svelte`, `Session.svelte`, `lib/overviewRunna.ts` i `lib/overviewTraining.ts` obrađuju planove, raspon trajanja, izvorne upute, aktivnosti i odredišta. | Izbor treninga vezati uz identitet i datum. Pri promjeni rasporeda ponovno provjeriti izbor. Trenutačni `Plan.svelte` pamti indeks. Ne tretirati retke teksta kao pouzdanu strukturu intervala. |
| Kalendar | `legacy/dashboard.ts → renderTrainingPatterns` i `renderCalendarDayDetail` već obrađuju `trainingPatterns.dailyRunCalendar` za prikaz trčanja. `overviewTraining` daje dnevne aktivnosti i pojedine tjedne zbrojeve. | Dijeliti podatkovne funkcije. Postojeći kalendar u Trening & Load ostaviti na mjestu. Dodati spajanje planova, revizija i svih sportova po danima. |
| Tijek dana | `overview/Energy.svelte` obrađuje krivulju energije, `DayView.svelte` slaže kronologiju, `makeDashboardAnnotations` grupira aktivnosti i životne događaje po datumu. | Zajedničku vremensku os graditi iz stvarnih vremenskih oznaka. Dnevni agregat, grupirana oznaka ili zapis bez sata ne daju dovoljno podataka za položaj na minutnoj osi. |
| Aktivnost i ciljevi | `lib/overviewActivity.ts` izračunava korake i minute intenziteta. `DayView.svelte` već prikazuje tri prstena i podatak o djelomičnoj pokrivenosti. | Koristiti osobne ciljeve. Minute intenziteta su umjerene minute plus dvostruke intenzivne. Potrošnju energije prikazivati kao podatak o aktivnosti. |
| Mjerenja | `lib/overviewHealth.ts` i `overview/Measurements.svelte` pokrivaju san, oporavak, kretanje i pet zona pulsa za dan ili sedam dana. | Sačuvati `available`, `partial`, `stale` i `missing` po pokazatelju. Trenutačni pragovi zona vrijede za današnji prikaz. Povijesno vrijeme u zonama ostaje zasebno. |
| Prognoza | `frontend/src/WeatherForecast.svelte` objavljuje prognozu. `overview/Weather.svelte` i `overviewWeather()` biraju datum, sat početka ili dnevni raspon za Bjelovar. | Dodati probni termin kao lokalni odabir bez upisa u Runna kalendar. Razlikovati prognozu i zabilježene uvjete na ruti. |
| Opterećenje | `overviewTraining` i dio `load` komponente `DayView.svelte` prikazuju Garminov status, fokus, akutno i kronično opterećenje, `loadRatio` i sažetak trčanja. | Zadržati izvorni Garminov omjer ako postoji, pokrivenost i poveznice `#training-load`, `#running-comparison` i `#performance-plan`. |

Dvije razlike bitne su za izračune. `overviewDistance` dopunjuje nepoznatu ukupnu duljinu samo ako se slažu završetak naslova i zaglavlje uputa. `scheduleFor` polazi od današnjeg dana u Zagrebu za aktualni raspored, dok aktivnosti pripadaju datumu u zaglavlju. `plan7d` pokriva danas i sljedećih šest dana. Za prikaz od sutra do sedmog dana ili za ponedjeljak–nedjelju izračunati traženi raspon po stvarnim datumima i provjeriti potpunost liste planova.

### 7.4. Stanje, osvježavanje i pohrana

`overview/day.ts` definira pet zajedničkih spremnika. `daily` nosi osnovni dnevni odgovor i izvedene vrijednosti. `skin` i `checkIn` popunjavaju se iz `legacy/dashboard.ts`. `forecast` popunjava `WeatherForecast.svelte`. `archived` prima planove iz `analytics/TrainingDecision.svelte` i prazni se pri ponovnom izračunu izvještaja. Svaki dodatni zapis prije prikaza treba povezati s odgovarajućim datumom. Arhivirani plan služi kao rezerva ako za odabrani dan nema aktualnog plana.

- **Promjena dana.** `changeDate` mijenja zajednički `#date` i šalje `change`. `lib/dashboardDate.ts` provjerava prijelaz dana prema Zagrebu, odgađa promjenu dok je otvoren dijalog ili traje spremanje označeno s `data-day-saving` te razlikuje aktivno listanje povijesti od povratka nakon ponoći. Pregled datuma u malom dijalogu kalendara može imati lokalni izbor sve dok korisnik izričito ne prijeđe na cijeli dan.
- **Zahtjevi.** `load` dijeli aktivni dohvat za isti datum, koristi `lib/dailyNutritionCache.ts` pod ključem `dashboard:<datum>` i prekida zahtjeve za prethodni odabir. `finishSourceRefresh` može naknadno dopuniti odgovor. Prije prikaza provjeravaju se prekid, trenutačni odabir i datum odgovora. Ako osvježavanje ostane bez Garminovih izvora, korisnik može zadržati posljednje poznate podatke istog dana uz upozorenje.
- **Stanja zaslona.** `showDayState` razlikuje `pending`, `visible`, `slow`, `refreshing`, `stale`, `error` i `arrived`. Pri promjeni dana bez dostupnog odgovora prikriva prethodni sadržaj i postavlja `aria-busy`. Ponovni pokušaj pokreće prisilno osvježavanje.
- **Odgođeni sadržaji.** `mountOnOpen` i `prepareSection` ograničavaju trošak sekundarnih prikaza. Prognoza i izvještaj o treningu imaju poseban tretman u aktivnom Pregledu. `loadSecondary` za temperaturu kože koristi interval provjere od pet minuta, za profil sat vremena, a za dnevnik provjeru datuma i potrebe. Ako V2.5 postane zadani prikaz, uskladiti tamošnju provjeru koncepta kako bi se stanje dnevnika pojavilo i bez parametra `pregled`.
- **Povratak iz pozadine.** `lib/tabResume.ts` u `sessionStorage` pod ključem `gps-tab-resume-v1` sprema stanje vezano uz adresu i unos povijesti. `dashboardViews.ts` vraća modul, pomak, sekciju, otvorene detalje i odabranu podkarticu oporavka. Trajne postavke rasporeda V2.5 odvojiti od ovog mehanizma. Obnova prikaza ne smije opet poslati zahtjev za spremanje.

### 7.5. Navigacija i radnje koje treba sačuvati

Postojeći modul `#view-overview` ima prečace **Danas, Aktivnost, Trening, Oporavak i Detalji**. U konceptima Aktivnost i Trening vode na `#day-movement` i `#day-runna`. Pri spajanju V2.5 ažurirati popis `views`, mapu `sectionViews`, `conceptTargets`, aktivnu sekciju i otvaranje skrivenog sadržaja u `lib/dashboardViews.ts`. Novi izbornik treba ugraditi u postojeću navigaciju aplikacije. Pomicanje se odvija u `#app-content`. Očuvati tipkovnički odabir, povijest preglednika, `popstate` i otvaranje nadređenih elemenata kroz `revealCollapsedTarget`.

| Odredište ili radnja | Postojeći ugovor koji treba sačuvati |
|---|---|
| `#overview-details` | Sedam sklopivih skupina obuhvaća san i oporavak, dnevne zapise, temperaturu kože, tjelesna mjerenja, naprednu analitiku, zone i izvore. Stara sidra `#lab-recovery-panel-…` i dalje vode u Pregled. Nalazi i EKG ostaju u Laboratoriju. |
| `#daily-check-in` | `saveJournal` šalje datum, RPE, umor, bolnost, raspoloženje i bilješke. Brzi unos mora očuvati neuređena polja i noviju skicu. `saveLifeEvent` i `deleteLifeEvent` zasebno obrađuju događaje. |
| `#training-decision` | Zadržati postojeći izvještaj, osvježavanje pri promjeni datuma i prijenos arhive. Ručno povezivanje aktivnosti s revizijom plana ima različitu svrhu od ocjene napora. |
| `#run-analysis` | `openOverviewAnalysis` nakon prelaska u Trening & Load zove `lib/selectedRun.ts → analyseRun` s ID-jem, vrstom i datumom. `analysisTarget` premošćuje kasno učitavanje analize. Provjeriti da su trčanje, datum i ID valjani. Duge brojčane ID-jeve čuvati kao tekst. |
| `#activity-details` | `openOverviewActivity` šalje `analytics:activity-select` s odabranom aktivnošću. Za bicikl i druge sportove koristiti njihove detalje. `saveActivityRpe` veže napor i napomenu uz ID aktivnosti, odvojeno od dnevnog RPE-a. |
| `#data-sources` i `#running-zones` | Ostaviti dostupne provjere izvora i postavke pragova i ako su pripadajuće kartice skrivene. Izravna poveznica smije privremeno prikazati cilj bez trajne promjene korisnikova rasporeda. |

Prije zamjene starog prikaza provjeriti i `APP_SHELL.md`, `frontend/src/overview/overview.css` te `frontend/src/lib/overviewDetails.css`. Posebno provjeriti da raspored kartica ne stvara dvostruke identifikatore, drugu instancu izvještaja ili paralelni dohvat istog dana.

<a id="izvori" name="izvori"></a>

## 8. Poslužitelj, izvori i podatkovni ugovori

Ovo poglavlje opisuje zatečeni kôd u radnom stablu. Offline HTML koristi ogledne podatke, bez poziva navedenim rutama. Sve rute u tablicama postoje u kodu. Dopune za V2.5 posebno su označene.

### 8.1. Put podataka i vlasništvo

`frontend/src/lib/api.ts` → `app.py` (FastAPI, Pydantic) → `server.py` (dohvat, normalizacija i izračuni) → odgovor za odabrani datum. Dodatne rute registriraju `studio_analytics/routes.py` i `nutrition/routes.py`. Lokalna definicija API-ja dostupna je kada aplikacija radi na `/api/openapi.json` i `/api/docs`. Dio odgovora tipiziran je samo kao rječnik pa za stvarna polja treba provjeriti i funkciju koja sastavlja odgovor.

| Izvor | Što pruža Pregledu | Granica uporabe |
|---|---|---|
| Garmin preko `safe_call` | Dnevni sažeci, san, HRV, energija, stres, puls, koraci, aktivnosti i zone | `garmin_mcp_source.read_compatible` prvo pokušava podržano čitanje preko MCP-a. Ako vrati `None`, slijedi `garmin_get` s poslužiteljskim tokenom. Ograničenje izvora obrađuje se kao 429. |
| Garmin Connect preko `safe_garmin_training_call` | Status treninga, akutno i kronično opterećenje, omjer i fokus | Provjeriti datum i stanje zasebnog izvora `garminTraining`. |
| Runna iCalendar | Najavljeni treninzi, izvorne upute, raspon trajanja i udaljenost | Kalendar se čita na poslužitelju. Probna promjena termina u Pregledu ne šalje se Runni. |
| SQLite i `studio_analytics` | Arhiva plana, aktivnosti, dnevnik, ocjene, opažanja i pokrivenost | Podaci mogu biti stariji ili nepotpuni. Činjenica da je tablica dostupna ne jamči cjelovit datum. |
| Open-Meteo preko `weather_forecast.py` | Prognoza za Bjelovar u zoni `Europe/Zagreb` | To je prognoza za lokaciju, odvojena od zabilježenih uvjeta na ruti trčanja. |

`server.py` koristi `ZoneInfo("Europe/Zagreb")` uz rezervnu lokalnu zonu računala ako učitavanje ne uspije. Modul prognoze traži zagrebačku zonu izravno. Pri isporuci provjeriti dostupnost pravila za tu zonu i oba prijelaza ljetnog računanja vremena. Datum zaglavlja i današnji datum u Zagrebu imaju različite uloge kod povijesnog i budućeg prikaza.

### 8.2. Glavni odgovor za datum

**GET `/api/dashboard?date=YYYY-MM-DD`** prihvaća i `force=1` za osvježavanje ili `continuation` za nastavak započetog čitanja. Bez datuma koristi se današnji lokalni datum. Nastavak ima prednost nad novim prisilnim dohvatom. Uspješan odgovor sadrži `ok`, `date`, `generatedAt`, `continuation`, `continuationDeferred`, `range`, `sources`, `normalized`, `capabilities` i `settings`. Bez konfiguriranog Garminova izvora moguć je odgovor `ok: false` s poljem `error` i praznim izvorima.

U nastavku je `D` odabrani datum. Putanje u prvom stupcu počinju unutar `normalized`.

| Polje | Sadržaj i jedinice | Primjena i ograničenje |
|---|---|---|
| `sleep`, `sleepDebt` | `date`, `score`, `totalSeconds`, `napSeconds`, `deepSeconds`, `lightSeconds`, `remSeconds`, `awakeSeconds`, `sleepTargetMinutes`, `history[]` i noćni prosjeci | Trajanje pretvoriti iz sekundi tek za prikaz. Dug sna računa se u prozoru od 14 dana s dostupnim potrebama za snom. |
| `recovery` | `hrvLastNight` i `hrvWeeklyAvg` u ms, `hrvStatus`, `restingHeartRate`, `restingHeartRate7d` u bpm, `stressLevel`, `restStressSeconds`, `steps`, `stepGoal` | Zadnje očitanje pulsa razlikuje se od pulsa u mirovanju. Dnevna vrijednost stresa nije zadnji uzorak. |
| `recovery.bodyBatteryHistory` | `points[]` s `timestamp` u ms, lokalnim `time` i `level`, zatim `sampleCount`, `startTime`, `latestTime`, `startLevel`, `latestLevel`, `minLevel`, `maxLevel`, `latestSource`, `fetchedAt`, `freshness` | `body_battery_day_series` spaja točke po vremenu i prednost daje detaljnom uzorku. Dnevni sažetak može dati vrijednost energije bez pripadajuće krivulje. |
| `dailySummary`, `recovery`, `healthSnapshot` | `hydrationMl`, `hydrationGoalMl`, `activeCalories`, `floorsAscended`, `minHeartRate`, `maxHeartRate`, disanje, SpO₂, `moderateMinutes7d`, `vigorousMinutes7d`, `intensityDays7d`, `intensityCompleteDays7d` | Koristiti ciljeve i pokrivenost iz zapisa. Dostupnost ovih polja ne uvodi upravljanje prehranom u Pregled. |
| `recoveryTrends`, `personalRecoveryBaseline`, `recoveryContributions` | Dnevne serije, osobna referenca i podloga za obrazloženja | Pozvati postojeću logiku `dated_inputs`, `personal_recovery_baseline` i `contributions` kroz rezultat poslužitelja. Ne prenositi ogledne pragove iz HTML-a. |
| `activitiesOnDate[]`, `activities[]`, `activity`, `activityDetail` | Aktivnosti na D, zadnjih najviše 12, posljednja poznata aktivnost i njezin mogući detalj | Za D koristiti točan datum i ID. Posljednja poznata aktivnost može biti od ranije. Popis od 12 nije dokaz da su obuhvaćene sve aktivnosti u sedam dana. |
| `training`, `garminTraining`, `weeklyContext` | `runCount7d`, `runDistance7dKm`, `trainingLoad7d`, `trainingBalance`, `trainingStatus` s `acuteLoad`, `chronicLoad`, `loadRatio` i `feedback`, lokalni RPE i životni događaji | Odvojiti Garminov status od zbroja opterećenja trčanja. `weeklyContext` je prozor D−6 do D. |
| `heartRateZones`, `overviewZones` | Granice zona i vremena Z1–Z5. Svaka zona ima `seconds`, `covered`, `daySeconds`, `dayCovered`, a odgovor i `runs`, `dayRuns` | `overview_running_zones` odvaja izostanak mjerenja od izmjerene nule, uklanja duplikate s ID-jem i isključuje saunu. Ne zamijeniti ga općim agregatom koji dopunjuje nule. |
| `runnaSchedule`, `planVsActual` | Aktualni raspored i sažetak usporedbe iz arhive | Različita referentna razdoblja i moguća različita dostupnost. Detalji su u 8.5. |

`build_dashboard` traži dnevne sažetke i HRV kroz 56 dana, zaključno s D. Povijest sna, Body Battery, stresa i koraka dijeli u četiri intervala od 14 dana. Dohvat hidratacije obuhvaća 14, `wellnessActivity` 28, a zadani raspon aktivnosti 365 dana. Ti brojevi označavaju upitane raspone, ne broj potvrđenih mjerenja.

### 8.3. Dodatne rute i granice upisa

| Metoda i putanja | Ulaz | Rezultat ili važna napomena |
|---|---|---|
| GET `/api/analytics/health` | `start`, `end`, `metrics` odvojene zarezima, 1–365 dana do danas | `rows[]` s datumom, vrijednostima i `observations` po metrici. `coverage` navodi `days`, `expectedDays`, `fetchedDays`, `availableStart`, `availableEnd`, `missingDates`, `stale`, jedinicu i izvor. |
| POST `/api/analytics/health/fetch` | JSON s `start`, `end`, `metrics[]`, najviše 14 dana | Dopunjava lokalnu arhivu. Vraća `rateLimited` i stanja `sources`. Nakon dopune ponovno čitati povijest. Za 90 dana prvo otvoriti lokalne retke, zatim dopuniti samo potrebne raspone. |
| GET `/api/analytics/recovery-context` | `end`, `days=14` ili `28` | Povijest oporavka iz arhive uključujući prethodno opterećenje. |
| GET `/api/skin-temperature` | `date`, `force` | Dodatni izvor odstupanja temperature kože. Učitavati uz potrebe detaljnog prikaza. |
| GET `/api/weather/forecast` | Bez parametara | `days[]`, `current`, `updatedAt`, `stale`. Bez upotrebljive prognoze vraća 503. Nema standardnog polja `ok` pri uspjehu. |
| GET `/api/journal` | `date` | `entry` ili `null`, `history` za 28 dana, dnevni `events` te `eventHistory` s najviše 200 događaja kroz 28 dana. |
| POST `/api/journal` | `date`, `mood` 1–5, `fatigue`, `soreness`, `rpe` 0–10, `notes` do 500 znakova | Danas ili u prošlosti. Vraća ponovno pročitani dnevnik. Potpuno prazan zapis briše red. |
| POST `/api/journal/events`, DELETE `/api/journal/events/{event_id}` | Za dodavanje `date`, opcionalni `time` kao HH:mm, `category`, `impact` 1–5 i `note` do 240 znakova | Životni događaji imaju zaseban identitet. Događaj bez vremena ne smije automatski završiti na ponoći. |
| GET `/api/activities/{activity_id}` | ID, opcionalni `force` | `activity`, `detail`, `localRpe` i podaci o izvorima. Detalji uključuju kvalitetu podataka, dionice i, gdje su dostupni, trag i analizu. Za zabilježene uvjete postoji GET `/api/activities/{activity_id}/conditions`. |
| GET i POST `/api/activities/{activity_id}/rpe` | ID od 1 do 20 ASCII znamenki. POST prima cjelobrojni `rpe` 0–10 ili `null` te `note` do 240 znakova | Vraća `activityId`, datum, naziv i `entry`. Traži aktivnost u arhivi. Prazna ocjena i prazna bilješka brišu lokalni zapis. |
| GET i POST `/api/analytics/activity-review/{key}` | `day`, za POST i `rpe` 0–10 te `feel` iz skupa 0, 25, 50, 75, 100 | Odvaja `watchRpe`, `watchFeel`, `manualRpe`, `manualFeel`, `checkedAt`. Ima različitu semantiku izmjene od običnog RPE-a. |
| POST `/api/analytics/training-decision` | Za postojeći prikaz `day`, `runnaOnly: true`, `workoutReview: true`, opcionalni `anchor` i `treadmill` | Čita dnevni izvještaj s arhiviranim `plans[]` i `activities[]`. Poziv ne potvrđuje vezu između plana i aktivnosti. |

**Važna zaštita dnevnika.** Prototip šalje samo tri vrijednosti u vlastitu memoriju. Pri integraciji treba mapirati `note` iz prototipa na `notes`, očuvati postojeće `soreness` i dnevni `rpe` te sačuvati tekstove duže od ograničenja prototipa od 400 znakova. POST zamjenjuje cijeli dnevni zapis. Prije upisa treba učitati točan dan i spriječiti spremanje zastarjelog obrasca ili uvesti djelomičnu izmjenu uz provjeru verzije.

**Odluka za RPE.** Prototip nudi 1–10 ili prazno, a stvarni API dopušta i 0. U `studio_analytics/activity_review.py` ručna ocjena iz `activity_reviews` ima prednost nad `activity_rpe`. Upis `null` u prvoj ruti za ocjenu i u drugoj nema isti učinak jer `activity_reviews` pri nadopuni čuva prethodnu vrijednost. Prije implementacije definirati jedinstveni postupak čitanja, izmjene i uklanjanja ocjene za konkretni ID te očuvati bilješku. Dnevni RPE u dnevniku ostaje zaseban.

### 8.4. Sinkronizacija, svježina i pogreške

- `garmin_reads.py` dijeli istovjetne aktivne poslove. Skup ima 12 radnika i kapacitet od 48 poslova. `build_dashboard` prvo raspoređuje ključne izvore. Početno čekanje na izvore ima proračun od 5 sekundi, a nastavak do 18 sekundi. To nisu zajamčena vremena cijelog HTTP odgovora.
- Ako odgovor sadrži `continuation`, nastaviti s istim datumom i istim tokenom od 32 heksadecimalna znaka. Poslužitelj pamti najviše osam skupova do 60 sekundi. Istekli ili pogrešno vezani nastavak vraća 410. `continuationDeferred` označava preostali posao bez dodijeljenog tokena. Ne pokretati paralelna prisilna osvježavanja po karticama.
- Za svaki izvor čitati `ok`, `partial`, `freshness`, `count`, `status`, `message`, `fetchedAt`, `cacheHit`, `cacheAgeSeconds` i `retryAfter` gdje postoje. Razlikovati `fresh`, `partial`, `stale` i `unavailable`. `runnaCalendar` i `runnaArchive` imaju uži skup polja i `configured`. Vrijeme posljednjeg mjerenja, vrijeme dohvata i vrijeme izrade odgovora tri su različita podatka.
- Zadana predmemorija izvora traje 300 s, za jučerašnji datum 900 s, starije datirane izvore 6 h, a za zone pulsa i profil Garmin Connecta 1 h. Rezervna snimka mlađa od 24 h može biti vraćena kao zastarjela nakon pogreške. Kod 429 poštovati odgodu izvora.
- `getDashboard` u `frontend/src/lib/api.ts` provjerava vraćeni datum i dijeli čitanja po danu. Prikladne završene odgovore zadržava do 60 s, odnosno 5 s kod statusa izvora 429 ili 5xx. Pri skoku na drugi datum treba otkazati ili zanemariti kasni odgovor za prethodni dan.
- `app.py` za HTTP pogrešku vraća `ok: false` i `error`. Kod nevaljanog zahtjeva vraća 422 i `details[]` s poljima `loc`, `msg` i `type`. Lokalni neuspjeh upisa mora ostaviti sadržaj obrasca dostupan za ponovni pokušaj.

### 8.5. Runna, arhiva i usporedba s izvedbom

`parse_runna_ical` prepoznaje trčanja iz sadržaja događaja i zadržava predstojeće događaje te današnje cjelodnevne događaje. `cached_runna_schedule` veže `referenceDate` za stvarni lokalni dan. Odgovor izlaže `nextRun`, najviše osam `upcomingRuns` i osam `upcomingEvents`, te `plan7d` i `plan14d` s brojem trčanja, poznatom kilometražom i pokrivenošću udaljenosti. Ti prozori počinju danas. Opcija V2.5 „Sljedećih 7 dana” počinje sutra.

Živi događaj može sadržavati `uid`, `title`, `description`, `location`, `runnaUrl`, `start`, `date`, `allDay`, `durationSeconds`, `durationRangeSeconds`, `distanceKm` i pokazatelje kvalitete udaljenosti. Cjelodnevni događaj nema pouzdano vrijeme početka treninga. Za izvorni tekst i trajanje koristiti `frontend/src/lib/overviewRunna.ts` i `overviewTraining.ts`.

Arhiva koristi SQLite u načinu WAL, putanju `GARMIN_DASHBOARD_DB_PATH` ili zadanu `garmin-dashboard.sqlite3`. Verzija sheme u pregledanom kodu je 21. `persist_runna_plan` sprema sva prepoznata predstojeća trčanja prije skraćivanja popisa za klijenta. Ključ je SHA-256 kombinacije UID-a, datuma, početka i naslova. Izmjena naslova ili termina može stvoriti dodatni red. Promjena distance pod istim ključem ažurira postojeći red. Arhiva čuva `first_seen` i `last_seen`, bez cjelovite povijesti revizija i izvornog opisa. Dnevni izvještaj iz arhive daje naslov, udaljenost, procijenjeni raspon trajanja i zadnje opažanje.

`plan_actual_summary` čita plan od D−55 do D+13 uz uvjet da je plan prvi put zabilježen najkasnije na D. Trčanja čita do D. Spaja ih redom, uz najviše jednu aktivnost po planu i vremenski odmak do jednog dana. Najveća dopuštena razlika u kilometrima iznosi `max(1, 0.25 × planKm)`. Ako udaljenost plana nije poznata, provjera udaljenosti otpada. Odgovor sadrži `past30d`, `next14d`, `weeks[]`, početak i veličinu arhive. Broj povezanih treninga može se razlikovati od broja treninga na kojima je dosegnuta puna udaljenost.

U scenariju 15 razlika od 2,78 km prelazi prag od 2,50 km za 10 km. Taj plan neće biti automatski odabran za 7,22 km. **Nema postojeće rute za trajnu ručnu potvrdu i poništavanje te veze.**

### 8.6. Dopune potrebne za vjernu implementaciju V2.5

| Potreba | Što nedostaje i što predlažemo |
|---|---|
| Tijek dana | Odgovor već sadrži točke Body Battery kada je izvor dostupan. Za puls i stres treba provjeriti stvarne sirove uzorke iz `heartRate` i `bodyBatteryIntraday`, dodati normalizirane vremenske serije s izvorom, jedinicom, pokrivenošću i prazninama. Nepodržanu seriju ostaviti nedostupnom. |
| Raspon kalendara | `training.trainingPatterns.dailyRunCalendar` pokriva 91 datum i samo trčanja. GET `/api/analytics/activities` također filtrira trčanja. Pripremiti zajedničko čitanje raspona iz plana, svih dnevnih sportskih aktivnosti i `analytics_activity_coverage`. Vratiti više aktivnosti i više planova po danu, potvrđene veze te odvojenu pokrivenost svakog izvora. |
| Promjena plana | Razdvojiti trajni identitet plana i njegovu reviziju. Spremiti odluku s ID-jem aktivnosti, revizijom, stanjem i vremenom. Omogućiti poništavanje bez gubitka izvornog zapisa, spriječiti dvostruko brojanje i tražiti ponovnu potvrdu nakon promjene revizije. |
| Prognoza | `ForecastCache` osvježava prognozu nakon jednog sata i dopušta stariju snimku istog dana. `hours[]` sadrži `time`, `temp`, `rain`, `wind`, `direction`. Današnji dan i šest sljedećih ne pokrivaju sedmi dan od sutra. Proširiti raspon ili za taj dan naznačiti nedostupnost. Osjet temperature, udari vjetra i satna vlažnost iz prototipa traže dodatna polja. |
| Postojeće oznake unosa | Ako ostaju prikazane, koristiti isključivo potvrđena vremena iz postojećeg izvora. GET `/api/nutrition/diary?date=YYYY-MM-DD` postoji, no dostupnost preciznog trenutka za svaku vrstu događaja treba zasebno potvrditi. Sav unos ostaje u Prehrani. |
| Postavke prikaza | U pregledanim rutama nema posebnog ugovora za postavke kartica V2.5. Za lokalni raspored dovoljna je verzionirana pohrana postavki u pregledniku. Sinkronizacija između uređaja zasebna je odluka. |

### 8.7. Osobna baza i stvarno značenje mjerenja

`server.py → personal_recovery_baseline` koristi `studio_analytics/baseline.py → reference`. Metoda `prior28-median-q7-v1` računa osobnu referencu za `hrv` u ms, `restingHeartRate` u bpm i `sleepSeconds` u sekundama. Granice prozora su D−28 do D−1. Trenutačni dan ne ulazi u vlastitu referencu.

- Koriste se valjane vrijednosti različitih datuma. Dvije proturječne vrijednosti istoga dana bez pouzdane revizije čine taj dan neodređenim. Nula je dopuštena za trajanje sna, ali nema ulogu valjanog HRV-a ili pulsa u ovoj funkciji.
- Potrebno je najmanje sedam valjanih dana za medijan i tipičan raspon. Donja i gornja granica su 25. i 75. percentil, s linearnom interpolacijom na indeksu `(n − 1) × p`. Jednakost s granicom pripada rasponu.
- Rezultat razlikuje `sampleStatus` i `currentStatus`. Vraća `sampleDays`, `missingDays`, `median28d`, `typical`, `delta`, `absoluteDelta`, `relativePercent`, `position` i `freshness`. Relativnu razliku ne računati uz nulti medijan.
- **Za Body Battery nema odgovarajuće četvrte reference u ovom odgovoru.** U prvom izdanju prikazati valjane točke i trend bez oglednog pojasa 57–86. Prije uvođenja reference dogovoriti uspoređuje li se zadnja vrijednost dana, jutarnja vrijednost ili ista satnica. Usporedba jutarnje vrijednosti s večernjim vrijednostima iz povijesti može dati pogrešan dojam.

`studio_analytics/health.py → METRICS` za arhivu navodi `hrv`, `restingHeartRate`, `sleepSeconds`, `sleepScore`, `stress`, `bodyBattery`, `dayRespiration`, `daySpO2` i `skinTemperature`. Dnevni niz `bodyBattery` u `daily_trends` čita `bodyBattery.latestValue` iz dnevnih sažetaka. Istog dana zadnji uzorak u detaljnoj seriji može imati drugu svježinu. `overviewHealth` bira valjanu točku ili dnevnu vrijednost kada je dopuštena zamjena, ali dnevni broj ne smije proizvesti izmišljenu krivulju.

`overviewZones` u aplikaciji obuhvaća **trčanja**. Primjer iz 4.5 ubraja i druge sportove. Preporuka je u prvoj inačici nazvati prikaz „Zone pulsa pri trčanju” i navesti pokrivenost. Proširenje na sve sportove zahtijeva usporediv izvor vremena po zoni za svaki sport i jasnu oznaku opsega.

<a id="model" name="model"></a>

## 9. Prijedlog arhitekture i pravila obrade podataka

Sljedeće stavke služe procjeni i razradi zadataka. Imena novih tipova i komponenti radni su prijedlozi. Prije uvođenja novih ruta provjeriti može li isti rezultat dati proširenje postojećeg odgovora ili čitanje iz arhive.

### 9.1. Jedan datum i jedan izračun po činjenici

```text
Postojeći odabir datuma u aplikaciji
  ├─ dnevni odgovor i stanje njegovih izvora
  ├─ dnevnik, podaci o aktivnosti, plan i njegova arhiva
  ├─ vremenske serije, osobne reference i podaci o pokrivenosti
  └─ raspored, prognoza i aktivnosti za traženi raspon
                ↓
Provjera datuma, identiteta, jedinica, pokrivenosti i svježine
                ↓
Model dana + model sedam datuma + provjerene veze plana i aktivnosti
                ↓
Kartice → detalji → postojeća odredišta u aplikaciji
                ↕
Lokalne postavke prikaza, odvojene od stvarnih dnevnih zapisa
```

| Odgovornost | Što ponovno iskoristiti | Izdvojiti ili dodati |
|---|---|---|
| Dnevni prikaz | `Overview.svelte`, `day.ts` i postojeći životni ciklus | Jedan model za odabrani datum. Pojedinačni odabiri u dijalozima ne mijenjaju datum bez izričite radnje. |
| Sažetak i pokazatelji | `DayView.svelte`, `Signals.svelte`, `Ridge.svelte`, `Mark.svelte` i `overviewHealth` | Funkcija koja vraća tekst, obrazloženje i izvore, bez pisanja u DOM. Proširiti izbor pokazatelja i ujediniti formatiranje. |
| Plan i izvedba | `Plan.svelte`, `Session.svelte`, `overviewTraining`, `overviewRunna.ts` | Odabrani plan po identitetu, raščlamba samo valjanih dionica, stanja potvrde i povratak u točan dan |
| Tjedan | Postojeći podaci o planu, dnevnim aktivnostima, arhivi i pokrivenosti | `TrainingWeek.svelte` i čista funkcija koja za raspon vraća sedam dana i zbrojeve. Odvojiti prozor kalendara od sedmodnevnog opterećenja. |
| Tijek dana | `Energy.svelte`, životni događaji i informacije o aktivnostima | `DayTimeline.svelte` sa zajedničkim odabirom trenutka i neovisnim nizovima uzoraka. Odvojiti crtanje, odabir i detalje događaja. |
| Ciljevi, mjerenja i opterećenje | `Measurements.svelte`, `overviewActivity`, `overviewHealth` i `overviewTraining` | Dosljedni izvori, jedinice, ciljevi i opis pokrivenosti. Jedan izračun za prsten, tekst i detalj. |
| Prognoza | `WeatherForecast.svelte`, `Weather.svelte` i `overviewWeather` | Dijeljeno čitanje. Izvorni sat, odabrani sat kartice i probni termin treninga tri su odvojena stanja. |
| Postavke i odredišta | `dashboardViews.ts`, `tabResume.ts` i dostupni elementi aplikacije | `OverviewPreferences.svelte`, verzionirani ključ, popis kartica i mehanizam privremenog otkrivanja bez druge globalne navigacije |

### 9.2. Minimalni predloženi tipovi za podatke koji nedostaju

Primjer je skica za provjeru ugovora između prikaza i podataka. Imena u nastavku ne mijenjaju postojeća polja iz poglavlja 8. Prilagodnik na jednom mjestu treba pretvoriti izvorne jedinice, validirati datum i sačuvati podrijetlo zapisa.

```ts
type LocalDate = string // YYYY-MM-DD u Europe/Zagreb
type Instant = string   // ISO 8601 s odmakom ili Z

type Coverage = {
  source: string
  state: 'complete' | 'partial' | 'missing' | 'unavailable' | 'future'
  stale: boolean
  fetchedAt: Instant | null
  measuredAt: Instant | null
  reason?: string
}

type DaySeries = {
  date: LocalDate
  metric: 'bb' | 'hr' | 'stress'
  unit: 'bpm' | '/100'
  points: Array<{ at: Instant, value: number | null }>
  coverage: Coverage
}

type PlanRef = {
  id: string
  revision: string
  date: LocalDate
  start: Instant | null
  title: string
  distanceM: number | null
  durationMinS: number | null
  durationMaxS: number | null
}

type SportRecord = {
  id: string
  date: LocalDate
  sport: string
  start: Instant | null
  durationS: number | null
  distanceM: number | null
}

type LinkDecision = {
  planId: string
  revision: string
  activityId: string
  state: 'candidate' | 'matched' | 'confirmed' | 'revoked' | 'needsReview'
  decidedAt: Instant | null
}

type CalendarDay = {
  date: LocalDate
  plans: PlanRef[]
  activities: SportRecord[]
  links: LinkDecision[]
  planCoverage: Coverage
  activityCoverage: Coverage
}
```

Predloženi model razdvaja raspoloživost podatka od njegove starosti. Skup može biti nepotpun i zastario u isto vrijeme. Za mjerenja i vremenske serije provjeriti jedinicu po ključnoj metrici. Datumi u kojima nema satnice ostaju kalendarski datumi. Prikaz može izračunati lokalni naziv dana iz datuma, bez nagađanja trenutka nastanka.

### 9.3. Tablica odluka za stanja

| Ulaz | Što se može prikazati | Što treba spriječiti |
|---|---|---|
| Učitavanje bez prvog odgovora | Kostur ili lokalno stanje učitavanja uz aktivan datum | Kratko pokazivanje mjerenja prethodnog datuma |
| Potpuni uspješni izvor s praznim popisom aktivnosti | Nema aktivnosti za taj datum, potvrđeni zbroj 0 | Poruka o pogrešci i zamjena zadnjom aktivnošću s drugog dana |
| Nepoznat plan ili nepotpun odgovor | Izvor i poznati dio. Za nedokazive ukupne vrijednosti crtica ili jasno označen djelomičan zbroj. | Zaključak o danu odmora, neuspjehu ili završetku |
| Pokriven raspored bez trčanja | Nema zakazanog trčanja. Ako izvor potvrđuje odmor, „Dan odmora”. | Izjednačavanje svakog praznog dana s odmorom |
| Podatak od ranije za isti dan | Vrijednost uz vrijeme i oznaku zastarjelosti. Ponovni pokušaj ako je prikladan. | Oznaka „upravo sinkronizirano” i brisanje starog valjanog zapisa zbog pada osvježenja |
| Nema osobne baze | Apsolutna vrijednost, dostupni dani i razlog izostanka usporedbe | Zadani ogledni raspon ili opis odstupanja bez baze |
| Budući datum | Plan i prognoza ako je dostupna | Mjerenja, procjena ostvarenog, upis u dnevnik ili nepostojeće nule |
| Upis u tijeku ili odbijen upis | Sačuvan sadržaj, jasan status i ponovni pokušaj na istom zapisu | Dvostruko slanje, prelazak na krivi datum ili lažna potvrda |
| Skriveno odredište | Privremeno prikazati i otvoriti traženu karticu ili ponuditi postojeće detalje | Trajno uključivanje kartice bez korisnikove odluke |

### 9.4. Vrijeme, serije i usporedbe

1. Odvojiti datum u zaglavlju, danas u Zagrebu, datum u dijalogu, početak razdoblja i vrijeme očitanja. Pri promjeni datuma ponovno provjeriti svaki rezultat prije upisa u stanje.
2. Učitati susjedne dane prema lokalnom kalendaru. Kod stvarnih vremenskih oznaka dan može imati 23 ili 25 sati. Pri ponovljenom satu zadržati odmak i redoslijed izvornih trenutaka. Noćni san pridružiti noći koju izvor veže uz datum buđenja. Vizualno ga odrezati na granici osi, a trajanje sačuvati cijelo.
3. Ne interpolirati preko prekida. Za svaki signal sačuvati izvorni sat i očekivani ritam. Kada je pokazivač između dvije točke definirati najbližu dopuštenu točku i maksimalnu udaljenost prema dostupnom izvoru. Prikazati stvarni sat svakog uzorka ako nisu poravnati.
4. Redoslijed događaja računati po izvornom vremenu. Zapis bez potvrđenog sata može u popis „Bez vremena”. Datum unosa, `recordedAt` spremanja i stvarni trenutak događaja mogu biti različiti. Ne razmještati ukupnu dnevnu vodu proizvoljno kroz dan.
5. Udaljenosti zbrajati u metrima, trajanje u sekundama i hidrataciju u ml. Pretvoriti u lokalni prikaz na izlazu. Ne zaokruživati kilometre prije usporedbe. Sačuvati valjanu nulu, a negativne ili neispravne vrijednosti obraditi po značenju polja.
6. Za višednevni trend prvo pročitati arhivu, prikazati pokrivenost i dopuniti potrebne intervale. Za graf od 90 dana referentna baza od prethodnih 28 dana i dalje je zaseban izračun. Pri dodiru točke jasno označiti predstavlja li referenca odabrani dan ili svaki povijesni datum.

### 9.5. Povezivanje plana i aktivnosti

- Identitet aktivnosti prenositi kao tekst. Izvorni identitet plana, pojedino pojavljivanje i reviziju treba razdvojiti. Arhivski ključ koji uključuje naslov i termin može se promijeniti dok korisnik i dalje smatra da gleda isti trening.
- Učitati sve važeće planove i aktivnosti za raspon. Za pretragu kandidata uključiti potrebne susjedne datume. U ukupnom prikazu granice ostaju točno sedam lokalnih datuma.
- Najprije primijeniti potvrđene, još valjane veze. Postojeći algoritam iz 8.5 može ponuditi kandidate. Više podjednako mogućih kandidata, promijenjena revizija i nedovoljna pokrivenost ostaju za provjeru. Prikazati razlog i usporedbu.
- Za početnu integraciju predlaže se najviše jedna aktivna veza po aktivnosti i po pojedinom planu. Ako jedan trening korisnik često snima u dijelovima, definirati pravilo kombiniranja prije promjene tog ograničenja. Dva trčanja istoga dana moraju se moći prikazati neovisno.
- Potvrda treba provjeriti postoji li ista revizija i isti ID aktivnosti. Jednako ponovljen zahtjev ne smije dodati novu aktivnu vezu ili drugi put pribrojiti kilometre. Poništavanje mijenja zapis odluke i čuva izvorni trening. Ponovni uvoz ne smije odmah poništiti ručnu odluku.
- Nakon potvrde ili poništenja iz istog rezultata obnoviti sažetak, plan, tjedan i odgovarajuće detalje. Ako se revizija u međuvremenu promijenila, prikazati razliku i ponovo tražiti izbor umjesto tihog prijenosa odluke.
- Stvarne kilometre brojiti po datumu aktivnosti. Ispunjenost plana veže se uz datum plana. Za vezu preko granice tjedna objasniti korisniku zašto se ta dva zbroja razlikuju.

### 9.6. Dodatna čitanja i spremanja

| Potreba | Predloženi minimalni ugovor | Kada ga koristiti |
|---|---|---|
| Sedam dana | Ulaz početak i kraj lokalnog raspona. Izlaz sedam `CalendarDay` zapisa, pokrivenost, vrijeme izrade i informacija o reviziji. | Jedno zajedničko čitanje po rasponu ako dnevni odgovor i arhiva već ne pokrivaju sve. Izbjegavati sedam punih zahtjeva za dashboard. |
| Mjerenja unutar dana | Datum, podržane serije, `DaySeries[]` te razlikovanje „izvor ne podržava” i „trenutačno nema zapisa” | Dio dnevnog odgovora ako je jeftin ili odgođeno kad se traže graf i dodatni pokazatelji. |
| Odluka o vezi | ID plana, revizija, ID aktivnosti, radnja, očekivana verzija odluke i ključ za prepoznavanje ponovljenog slanja. Povrat važeće veze i osvježenih vrijednosti. | Tek nakon korisničke potvrde. Kod pogreške ostaje prethodno stanje. Potrebna je nova trajna pohrana ili proširenje postojećeg modela. |
| Dnevnik i ocjena | Postojeće rute iz 8.3 uz očuvanje ostalih polja i razrješenje sukoba | Ručni upis, bez automatskog spremanja pretpostavljenih vrijednosti ili slanja pri samom otvaranju |
| Raspored kartica | Lokalni verzionirani zapis koji se provjerava pri čitanju | Dovoljan za konfiguraciju u istom pregledniku. Sinkronizacija preko računa nije dio prototipa. |

<a id="plan" name="plan"></a>

## 10. Plan provedbe, otvorene odluke i rizici

### 10.1. Preporučeni redoslijed izrade

Svaki korak ima provjerljiv završetak. Procjena složenosti je relativna. Najveći su rizici nepotpuni podaci i pogrešno ponašanje nakon upisa. Vremensku procjenu ima smisla dati nakon provjere uzoraka i arhive u prvom koraku.

| Korak | Područje i zadatak | Ovisi o | Završeno kada | Složenost |
|---|---|---|---|---|
| 0 | **Polazište.** Popisati lokalne razlike prema HEAD-u, potvrditi koje ulaze u granu za razvoj, sačuvati referentni HTML i skup oglednih primjera. | — | Izabrana radna kopija može se ponovno izgraditi i postojeći testovi daju poznatu početnu vrijednost. | Mala |
| 1 | **Provjera izvora.** Pripremiti anonimne primjere potpunog, djelomičnog i praznog odgovora. Provjeriti stvarnu dostupnost pulsa, stresa, revizija plana, višestrukih aktivnosti i prognoze na T+7. | 0 | Za svaki prikaz postoji polje, jedinica, izvor i ponašanje kad polja nema. Dokumentirane su potrebne promjene ugovora. | Velika |
| 2 | **Osnova sučelja.** Izdvojiti izračun sažetka iz starih DOM upisa. Uvesti zasebno uključivanje V2.5 za razvoj. Spojiti datum i postojeće upravljanje navigacijom. | 0, osnovni dnevni odgovor | Novi prikaz otvara se bez dvostrukog dohvata, stara sidra rade, ostali tabovi ostaju dostupni. | Srednja |
| 3 | **Dan samo za čitanje.** Ugraditi sažetak, izvore, četiri osnovna pokazatelja, postojeće ciljeve, mjerenja, opterećenje, dostupni plan i prognozu. | 1–2 | Korisnik može provjeriti svaku tvrdnju i otvoriti postojeće detalje. Dani 01–06 i 10–14 imaju ispravna stanja. | Srednja |
| 4 | **Plan, aktivnosti i tjedan.** Dodati raspon od sedam dana, pokrivenost, više sportova, pregled datuma i vezu na analizu preko ID-ja. Uključiti dionice i probni termin. | 1–3 | Isti skup podataka daje iste zbrojeve u planu, detalju i tjednu. Provjereni su prelazak nedjelje, mjeseca i godine. | Velika |
| 5 | **Grafovi i povijest.** Uvesti serije po dostupnosti, precizni odabir vremena, događaje, prekide i povijest 7/28/90 dana. | 1–3 | Očitavanje i prekidi odgovaraju izvornim uzorcima. Bez podržanog izvora serija ostaje nedostupna. | Velika |
| 6 | **Sigurnost upisa.** Ujediniti dnevnik i RPE s postojećim obrascima. Za odluku o vezi plana uvesti trajni zapis, provjeru revizije, ponavljanje i poništavanje. | 1, 3–4 i odluke O3–O5 | Prolazi scenarij 15 i nakon ponovnog učitavanja. Ne gube se polja dnevnika, bilješke ni zapis aktivnosti. | Velika |
| 7 | **Prilagodba.** Uvesti raspored, odabir pokazatelja, gustoću, sklopivost i dostupnost skrivenih odredišta u postojećoj navigaciji. | 2, stabilni ključevi kartica i pokazatelja | Promjena širine, oštećen zapis, reset i povratak iz drugog taba čuvaju ispravno stanje. | Srednja |
| 8 | **Završna provjera i uvođenje.** Pristupačnost, regresije, mjerenje učitavanja, fizički uređaji i kontrolirano prebacivanje zadanog prikaza. | 3–7 | Prolaze kriteriji iz 11, uključujući stvarni put povratka na prethodni prikaz. | Srednja |

Koraci 4 i 5 mogu teći paralelno nakon dogovora o identitetu aktivnosti, datumima i pokrivenosti. Postavke se mogu započeti uz korak 2, čim se utvrde stabilni ključevi. Ručni upis veze treba odvojiti od prikaza kandidata kako bi se tjedan mogao provjeriti i prije migracije baze.

### 10.2. Odluke za planiranje

Odluka da se **V2.4 izostavi** već je donesena. Niže navedeni prijedlozi služe kao početne vrijednosti za plan i mogu se promijeniti prije implementacije.

| ID | Otvoreno pitanje | Predložena početna odluka | Zašto je bitno |
|---|---|---|---|
| O1 | Što određuje raspon kad korisnik gleda stariji datum? | „Ovaj tjedan” preimenovati u „Tjedan odabranog dana” kad D nije danas. Za relativne prozore jasno istaknuti polazišni datum ili zadržati T i to navesti u naslovu. | Izbjegava zbrajanje prošlog dana s današnjim rasporedom. |
| O2 | Što radi klik na datum? | Zadržati brzi dijalog. Dodati eksplicitni gumb „Otvori cijeli dan” koji koristi postojeći odabir datuma. | Pregled nekoliko dana ne smije pokrenuti više punih učitavanja niti odbaciti skicu dnevnika. |
| O3 | Kada je plan ostvaren? | Odvojiti vezu od dosegnute kilometraže. Za planove samo s trajanjem zasebno definirati mjeru ili ih prikazati izvan kilometarskog omjera. | Strogi prag primjerka ne opisuje intervalni ili vremenski trening u svim slučajevima. |
| O4 | Kako obrađivati izmjenu termina, novi plan i podijeljeno snimanje? | Čuvati odluku uz reviziju. Na novu reviziju tražiti pregled. Početno dopustiti jednu aktivnu vezu na svakoj strani i izričito označiti neriješene slučajeve. | Sprječava dvostruko brojanje i pogrešno automatsko priznavanje. |
| O5 | Koji ekran uređuje dnevnik i RPE? | Ponovno koristiti postojeće postupke spremanja. Podržati postojeću nulu, sve tekstove do granice API-ja i razliku između uklanjanja ocjene i brisanja bilješke. | Tri različita zapisa o naporu ne smiju se međusobno prebrisati. |
| O6 | Koje vremenske serije i referentne raspone prikazati odmah? | Body Battery iz stvarnih uzoraka. Puls i stres samo uz potvrđene točke. Za san, HRV i RHR koristiti postojeću osobnu bazu, a za BB do daljnjega bez usporednog pojasa. | Uklanja proizvoljne krivulje i pragove. |
| O7 | Koje sportove uključiti u zone i što znači ukupno vrijeme? | Izričito označiti zone trčanja. U trajanje tjedna uključiti sve odabrane sportske aktivnosti. Odrediti koristi li se aktivno ili proteklo vrijeme. | Učinak pauza i obuhvat sportova moraju biti jasni. |
| O8 | Kako prikazati zadnji budući dan i nepotpune vremenske podatke? | Tražiti pokrivenost kroz T+7 ako izvor to omogućuje. U suprotnom zadržati plan i označiti nedostupnu prognozu ili polje. | Nedostatak prognoze ne smije ukloniti trening. |
| O9 | Treba li dijeliti postavke između uređaja? | Prvo lokalni profil po širini, bez spremanja osjetljivih zapisa. Usklađivanje preko korisničkog računa zasebna je nadogradnja. | Smanjuje opseg upisa i čuva odvojene rasporede. |
| O10 | Što napraviti s informativnim oznakama unosa? | Koristiti samo raspoložive vremenski potvrđene događaje kroz postojeći izvor. Bez sata prikazati odvojeno ili izostaviti. | Ne uvodi V2.4 i ne izmišlja vrijeme obroka ili pijenja. |
| O11 | Što postaje zadani prikaz nakon provjere? | Privremeno zadržati povratak na dosadašnji prikaz i poznate adrese A/B/C. O uklanjanju starih varijanti odlučiti tek nakon provjere poveznica i podataka. | Omogućuje povratak bez gubitka spremljenih zapisa. |

### 10.3. Zaštita podataka, pouzdanost i održavanje

- **Podaci iz vanjskog izvora.** Naslovi i opisi Runne, nazivi aktivnosti i korisničke bilješke mogu sadržavati proizvoljan tekst. Prikazivati ih kao tekst kroz Svelte. Konstrukcije `innerHTML` iz demonstracije ne prenositi na neprovjereni sadržaj. Provjeriti odredišta vanjskih poveznica.
- **Sadržaj zapisa.** Korisničke bilješke, podatke računa, Garmin tokene, privatni Runna URL i sirove odgovore ne uključivati u zapise dijagnostike, demonstracije ili poruke pogrešaka. Za testne primjere koristiti sintetičke ili anonimizirane podatke.
- **Ponovno učitavanje.** Odvojiti prikaz spremljene vrijednosti, lokalne skice, aktivnog upisa i pogreške. Kasni odgovor stare verzije ne smije zamijeniti noviji odabir. Ručna promjena ne smije se ponovno poslati zbog obnove taba.
- **Opterećenje.** Prvo prikazati osnovne informacije o danu. Detalje aktivnosti i 90-dnevne serije učitavati po potrebi. Za grafove u skrivenim karticama odgoditi mjerenje širine do otvaranja. Pri uklanjanju osloboditi promatrače, događaje i instance grafikona.
- **Migracija.** Ako se uvede tablica odluka o vezama, pripremiti migraciju iz stvarne verzije sheme u odabranoj osnovi, provjeriti kopiju baze te ponašanje pri povratku na stariji poslužitelj. Prebacivanje prikaza i promjena baze zahtijevaju odvojene korake povratka.

<a id="provjere" name="provjere"></a>

## 11. Kriteriji prihvata, provjere i uvođenje

### 11.1. Što je provjereno pri izradi dokumenta

| Provjera | Stvarni opseg i rezultat |
|---|---|
| Ponovna izrada prototipa | `build.mjs` iz lokalnih izvora proizveo je 173 746 bajtova s istim SHA-256 kao otvorena datoteka V2.5. |
| `verify.mjs` | Prošlo svih 15 scenarija na 320, 390, 768 i 1440 px, ukupno 60 kombinacija. Provjereni su i detalji na 390 i 1440 px. Nisu zabilježene pogreške preglednika ili vanjski zahtjevi. |
| `calendar-test.mjs` | 15 scenarija × 3 raspona × 7 dana × 3 širine = 945 otvaranja. Prošli su datumi, dnevni dijalozi, kontrolni zbrojevi, djelomični podaci, potvrda i poništavanje, skrivene kartice te slučajevi oštećene i nedostupne pohrane. |
| `layout-test.mjs` | Prošlo na 320, 390 i 1440 px. Poredak, skrivanje, izbor pokazatelja, gustoća, 28 dana, sklapanje trake, obnova, odvojenost profila i reset. |
| `sweep.mjs` | 15 širina od 320 do 1696 px × 2 gustoće × 4 redoslijeda × 4 scenarija (03, 06, 09, 15) = 480 kombinacija. Izlaz je `480 cases []` za provjerena prelijevanja i preklapanja. |
| `extra.mjs` | Prošlo na 320, 390 i 1280 px. Dnevnik, probni termin, oznake i serije, RPE, povratak iz analize, promjena plana i reset privremenog stanja. |
| `doc-inventory.mjs` | Iz stvarno generiranog lokalnog HTML-a očitane su tablice poglavlja 6, s datumom fiksiranim na 13. 12. 2026. |
| Postojeća aplikacija | `pnpm check` u pregledanoj kopiji završio je s 0 pogrešaka i 0 upozorenja. Python `unittest` za `test_overview*.py` prošao je 25/25 testova uz izdvojenu putanju za testnu bazu. |

Brojevi označavaju različite vrste prolaza. Ne zbrajati ih kao broj zasebnih testova. Prototip je provjeren u Chromiumu s prilagodbom vidljive širine. Ove provjere ne pokrivaju stvarni Garmin račun, produkcijsku sinkronizaciju, fizičke telefone ili kompletnu integraciju novog prikaza. Prilikom pripreme specifikacije nije pokrenut cijeli E2E skup aplikacije.

### 11.2. Kriteriji za integriranu verziju

| ID | Provjera | Očekivani rezultat |
|---|---|---|
| A01 | Prvi ulazak, izravan ulazak preko sidra i povratak iz pozadine | Jedan aktivan datum. Ispravan tab, otvoren detalj, položaj i fokus. Nema duplikata zahtjeva ili ID-jeva elemenata. |
| A02 | Brzo D → D−1 → D+1 uz odgovore u drukčijem redoslijedu | Sažetak, plan, graf, dnevnik i naslov uvijek pripadaju odgovarajućem datumu. |
| A03 | Ponoć u Zagrebu, oba prijelaza sata, prvi dan godine, prijestupni dan i san preko ponoći | Obuhvaćeno je točno sedam lokalnih datuma. Dvostruki sat ne gubi točke. Otvoreni upis ne prelazi na drugi dan. |
| A04 | 0, `null`, nedostupan, nepotpun i zastario podatak za svaki izvor | Sačuvane su valjane nule, poznat obuhvat i oznake. Nema `NaN`, `undefined`, beskonačnosti, lažnog odmora ili očitanja iz budućnosti. |
| A05 | Baza sa 6 i 7 valjanih dana, ponovljeni dan s proturječjem, vrijednost na granici kvartila | Samo dostatni podaci imaju usporedbu. Nema dvostrukog brojanja datuma ili pogrešnog prijenosa oglednih raspona. |
| A06 | 1/7/28/90 dana, više ritmova uzorkovanja, dan bez signala i samo jedan uzorak | Osi, prekidi, jedinice, prosjeci i oznake odgovaraju stvarnim vremenima. Moguće je otvoriti povijest i kada danas nema vrijednosti. |
| A07 | Dva trčanja, bicikl i šetnja istoga dana te duplicirani ID | Svaka aktivnost broji se jednom. Kilometraža trčanja isključuje ostale sportove. Analiza i povratak biraju točan ID. |
| A08 | Plan bez udaljenosti, cjelodnevni plan, više od osam planova, revizija i otkazivanje | Ne izmišljaju se kilometri ili termin. Arhivski i aktualni plan ne smiju se dvaput brojiti. |
| A09 | Scenarij 15, prekid veze pri upisu, dvoklik, ponovno učitavanje i nova revizija | Ručna odluka ima jednoznačan rezultat i može se poništiti. Izvorni zapisi ostaju nepromijenjeni. |
| A10 | Dnevnik s 450 znakova, bolnošću i RPE-om, izmjena samo raspoloženja, istodoban drugi upis | Ostala polja ostaju sačuvana, skica preživljava pogrešku, sukob se jasno prikazuje. Ocjena konkretne aktivnosti ne mijenja dnevni RPE. |
| A11 | Probni termin između sati, zadnji sat prognoze i T+7 | Termin plana je nepromijenjen. Nedostupni završetak prikazan je kao nedostupan. Nema zamjene prognozom drugog datuma. |
| A12 | Oštećene postavke, blokiran `localStorage`, promjena širine 999 ↔ 1000 px i zadnja dostupna skrivena kartica | Korisnik uvijek ima pristup postavkama i povratku na zadano. Promjena jednog profila ne mijenja drugi. |
| A13 | Tipkovnica, čitač zaslona, dodir, povećanje teksta i smanjene animacije | Svi postupci su dostupni bez miša i bez oslanjanja na boju. Aktivni element nije iza fiksne trake. Dijalog ne gubi fokus. |
| A14 | Istek nastavka 410, ograničenje 429, prognoza 503, prekid mreže i povratak | Odgovarajući izvor prikazuje svoje stanje. Dostupni izvori ostaju korisni. Poštuje se preporučena odgoda, bez petlje pokušaja. |
| A15 | Otvaranje Prehrane, Trening & Load, Laboratorija te starih poveznica na oporavak | Nema promjene vlasništva funkcija, slučajnog upisa ili dvostruke navigacije. Pregled ne otvara arhivu nalaza niti uvodi V2.4. |
| A16 | Usporedba svih 15 primjera s modelom stvarne aplikacije | Svaka demonstrirana radnja ima pokrivenu stvarnu putanju, kontrolirano nedostupno stanje ili obrazloženo odstupanje evidentirano uz odluku. |

### 11.3. Postojeći testovi koje treba proširiti

- U `tests/e2e/` koristiti `overview-day.spec.ts`, `overview-concepts.spec.ts`, `overview-sources.spec.ts`, `overview-retry.spec.ts`, `overview-health.spec.ts`, `overview-details.spec.ts`, `overview-run-analysis.spec.ts` i `overview-training-model.spec.ts`. Posebno proširiti testove kalendara, trajne odluke i preraspoređivanja kartica.
- Za regresije provjeriti `bottom-navigation.spec.ts`, `navigation-reliability.spec.ts`, `dashboard-resume.spec.ts`, `background-session.spec.ts`, `chart-refresh.spec.ts`, `pwa-network-recovery.spec.ts`, `weather.spec.ts`, `recovery-context.spec.ts`, `personal-reference.spec.ts`, `lab-progressive.spec.ts` i `lab-swipe.spec.ts`.
- U `tests/` proširiti `test_overview_integrity.py`, `test_overview_measurements.py`, `test_overview_source_ranges.py`, `test_overview_zones.py`, `test_plan_actual.py`, `test_runna_coverage.py`, `test_personal_reference.py`, `test_weather_forecast.py` i `test_training_patterns.py`.
- Uvesti provjeru stvarnog spremanja i ponovnog čitanja na izdvojenoj bazi. Pokriti prelazak s prethodne sheme, staru odluku i novu reviziju, ponavljanje istog zahtjeva te povratak starog prikaza.

### 11.4. Mjerenje i uvođenje

Za usporedbu prije i poslije mjeriti vrijeme do prvog korisnog dnevnog prikaza, trajanje promjene dana i otvaranja detalja, broj i veličinu zahtjeva, trajanje crtanja grafa te preostale slušatelje nakon višestrukih promjena dana. Razdvojiti prvi ulazak, podatke iz predmemorije i sporu mrežu. Pragove dogovoriti prema izmjerenoj osnovi. Ugrađeni rokovi dohvata iz 8.4 nisu ciljevi brzine sučelja.

Prvo uključiti V2.5 kao zaseban razvojni odabir, zatim usporediti iste datume u starom i novom prikazu s istim odgovorima. Na fizičkom mobitelu i računalu provjeriti dostupnost svih kartica i povratak. Prije prebacivanja zadanog prikaza provjeriti dovršene migracije, kopiju baze i povratak. Ako se pojavi problem, isključiti novi raspored uz očuvanje pohranjenih odluka i dnevnika. Zasebno riješiti kompatibilnost baze ako je shema promijenjena.

<a id="datoteke" name="datoteke"></a>

## 12. Karta izvora i reprodukcija prototipa

### 12.1. Datoteke prototipa

Osnovna mapa je `tmp/concepts/v25/`. To je lokalna radna mapa koju Git u ovoj kopiji zanemaruje. Prijenosni paket uz dokument zato čuva i izvore potrebne za ponovnu izradu oglednog HTML-a. Za samo otvaranje dovoljan je `Pregled-V2.5-offline.html`. U paketu su i `Citaj-me.txt`, mapa `snimke/` te tablični podaci iz poglavlja 6 u `tmp/concepts/v25/doc-check/scenarios.json`. Paket ne sadrži cijelu aplikaciju ili njezinu bazu.

| Izvor | Sadržaj i odgovornost |
|---|---|
| `page.html` | Struktura dokumenta, oznake za umetanje CSS-a i JS-a, zaglavlje, odabir primjera, navigacija, dijalog, najave, CSP |
| `data.js` | Kalendar, lokalno oblikovanje, prognoza, 15 primjera, generiranje uzoraka, događaja i povijesti |
| `base.js` | Ikone, DOM pomoćne funkcije, zajednički dijalog, obavijesti, grafički sažeci, rasponi, izbor primjera i upute |
| `app.js` | Početni odabir, sažetak, promjena statusa plana, stanje dana, inicijalizacija i tipkovnica |
| `details.js` | Izvori, objašnjenje, dnevnik, primjer analize i RPE |
| `plan.js` i `plan.css` | Predlošci treninga, dionice, rezultat, izvorne upute, promjena treninga i prognoza za termin |
| `week.js` i `week.css` | Datumi, raspored i ostvarenje, dnevni dijalog, informacije o izračunima i povezivanje s planom |
| `flow.js`, `flow.css` i `tracks.js` | Serije po satima, SVG grafovi, filtri, događaji, vremenske trake i usporedba uzoraka |
| `health.js` i `health.css` | Povijest i usporedba s bazom, odabir točke, razdoblja i pojedinosti četiri pokazatelja |
| `aside.js` i `aside.css` | Ciljevi, prsteni, mjerenja, zone i samostalna prognoza |
| `prefs.js` | Katalog kartica i pokazatelja, zadano stanje, provjera pohrane, nacrt postavki, strelice i povlačenje |
| `layout.js` | Sastavljanje kartica, prekidi stupaca, vidljivost, sklapanje, lokalne poveznice i dodatni pokazatelji |
| `main.css`, `tuning.css` i `custom.css` | Vizualna osnova, dorađene oznake i grafovi, prilagodljiv raspored, postavke i odabir gustoće |
| `build.mjs` | Čita izvore, ugrađuje vektore, izolira glavne funkcije modula, provjerava sintaksu i zapisuje jedan dokument |
| `verify.mjs`, `layout-test.mjs`, `calendar-test.mjs`, `sweep.mjs` i `extra.mjs` | Izolirane provjere iz 11.1. `extra.mjs` stvara i jednu snimku mobilnog prikaza. |
| `screen.mjs`, `viewsBase.js` i `package.py` | Snimanje odabranih prikaza, stvaranje korisničkog paketa, kontrola ZIP sadržaja i sažetka HTML-a |
| `doc-inventory.mjs` | Pomoćno očitanje scenarija za ovaj dokument. Nije dio izvršnog koda prototipa. |

`build.mjs` povrh tih datoteka čita **`tmp/concepts/spoj/Ridge.svelte`** i **`frontend/src/overview/Mark.svelte`**. Prvi izvor daje planinski prizor. Skripta razvija petlje za stabla, dodaje zvijezde te razrede za sunce i ptice. Drugi daje putanje ikona. Izdvajanje ovisi o obliku izvornog teksta. Ako se promijene ti predlošci, uz sintaksu valja provjeriti i prikaz ilustracije i ikona.

Redoslijed CSS-a je `main → flow → plan → health → aside → week → tuning → custom`. JavaScript nakon ugrađenih vektora i putanja ide redom `data → base → flow → plan → health → aside → week → details → tracks → prefs → layout → app`. Posljednji korak ugrađuje sadržaj u `page.html`. Testne skripte i Python ne ulaze u isporučeni HTML.

### 12.2. Ponovljiva izrada i provjera

Naredbe su za PowerShell iz korijena projekta ili raspakiranog pratećeg paketa. Za izradu HTML-a dovoljan je Node.js i priložena struktura izvora. Za testne skripte potreban je i `@playwright/test` s instaliranim Chromiumom. Prateći paket ne uključuje `node_modules` ni preglednik.

```powershell
$source = 'tmp/concepts/v25'
$output = Join-Path $source 'doc-check'
node "$source/build.mjs" "$output"
$html = Join-Path $output 'Pregled-V2.5-offline.html'
Get-FileHash -Algorithm SHA256 -LiteralPath $html
node "$source/verify.mjs" "$html"
node "$source/layout-test.mjs" "$html"
node "$source/calendar-test.mjs" "$html"
node "$source/sweep.mjs" "$html"
node "$source/extra.mjs" "$html"
node "$source/doc-inventory.mjs" "$html"
```

Referentni SHA-256 HTML-a iz ovog pregleda je `620353e1ab032d10292fc53e6f9a7b08330ea8cf91dfc5e75302ddc4166b0f2d`. Datum sadržaja ovisi o otvaranju datoteke. Skripta `doc-inventory.mjs` fiksira vrijeme za usporedbu s poglavljem 6. Za datum različit od nedjelje posebno usporediti sva tri raspona.

Dodatne naredbe u nastavku vrijede za **punu radnu kopiju** nakon instalacije projektnih ovisnosti. Prve dvije su ciljane provjere. Posljednje dvije su preporučena provjera izrade i ciljani E2E prolaz pri integraciji. `pnpm build` ponovno izrađuje `dist/`. `playwright.config.ts` pokreće izdvojeni poslužitelj i smješta testnu bazu te sigurnosne kopije pod `tmp/`.

```powershell
pnpm check
py -3.14 -B -m unittest discover -s tests -p "test_overview*.py"
pnpm build
pnpm exec playwright test --project=chromium "overview-.*\.spec\.ts"
```

### 12.3. Gdje nastaviti čitanje

| Tema | Datoteke u punoj radnoj kopiji |
|---|---|
| Pokretanje, navigacija i povratak | `APP_SHELL.md`, `frontend/src/startup.ts`, `frontend/src/main.ts`, `frontend/src/legacy/dashboard.ts`, `frontend/src/lib/dashboardViews.ts`, `frontend/src/lib/dashboardDate.ts`, `frontend/src/lib/tabResume.ts` |
| Postojeći modeli i stilovi Pregleda | `frontend/src/overview/`, `frontend/src/lib/overviewHealth.ts`, `frontend/src/lib/overviewActivity.ts`, `frontend/src/lib/overviewTraining.ts`, `frontend/src/lib/overviewRunna.ts`, `frontend/src/lib/overviewDetails.css` |
| Mjerenja i osobne reference | `PERSONAL_REFERENCE.md`, `RECOVERY_CONTEXT.md`, `studio_analytics/baseline.py`, `studio_analytics/recovery.py`, `studio_analytics/health.py` |
| Aktivnosti i odluke o treningu | `TRAINING_DECISION.md`, `ACTIVITY_DATA_QUALITY.md`, `RUN_CONDITIONS.md`, `studio_analytics/training_decision.py`, `studio_analytics/activity_review.py`, `frontend/src/lib/selectedRun.ts` |
| Ugovori, arhiva i izvori | `app.py`, `server.py`, `garmin_reads.py`, `garmin_mcp_source.py`, `weather_forecast.py`, `studio_analytics/routes.py`, `studio_analytics/migrations.py`, `frontend/src/lib/api.ts` |
| Tehnologije i isporuka | `package.json`, `pnpm-lock.yaml`, `tsconfig.json`, `vite.config.ts`, `requirements.txt`, `playwright.config.ts`, `public/service-worker.js`, `public/training-outbox.js`, `MAINTENANCE.md` i `RELEASES.md` |

Za vizualnu provjeru u paketu krenuti od `snimke/06-Pregled-racunalo.png`, `snimke/06-Pregled-mobitel.png`, `snimke/09-Kalendar.png`, `snimke/09-Pregled-dana.png`, `snimke/Prilagodi-kartice.png` i `snimke/Prilagodeni-raspored-mobitel.png`. Ogledni HTML ostaje referenca za istraživanje interakcija. Za stvarne podatke, granične slučajeve i odluke o provedbi mjerodavni su provjereni ugovori i kriteriji prihvata.

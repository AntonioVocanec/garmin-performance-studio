# Garmin Performance Studio – revizija R2
2026-12-23

## Odluke

Aktivirano GPS-20261223-r2-01, kod 1de4e61a. Osnovica je Git 434b3ecd i izdanje GPS-20261223-dot-final-02. Nalazi iz FINAL_REPORT_R2.md i GPS_REVIZIJA_PRILOZI_02.zip provjereni su na izdvojenoj radnoj kopiji. Privatni prilozi i stvarne vrijednosti mjerenja ostaju izvan Gita.

## Izmjene

- TL2-VO2-01. ActivitySync nakon čitanja potvrđenih lokalnih aktivnosti razlikuje broj trčanja po lokalnom danu u godišnjem prozoru. Pri prvom uključivanju uzima današnja trčanja, bez skupnog povijesnog uvoza. Red sprema pokušaje po datumu kroz restart. Namjenska provjera koristi get_max_metrics_range za isti početni i završni dan uz daily i running. Uspoređuje prijavljeni profil, vlasnika aktivnosti i vezu privatne arhive s bazom. Arhiva odbacuje prenesene, proturječne i pogrešno datirane točke. Jednako zaokružena vrijednost na drugom potvrđenom datumu vrijedi. Postojeće točke ne brišu se praznim odgovorom.
- VO₂ ima zasebno ograničenje od tri pokušaja dnevno za novu metriku, do tri po datumu uz odgodu kod greške. Početna provjera već spremljenog trčanja ima samo jedan pokušaj. Redoviti dohvat kasnije može dopuniti datum. Prazan odgovor, privremeno ograničenje i greška imaju odvojene statuse. Lokalni nadzor prikazuje ishod zadnje namjenske provjere za danas odvojeno od stvarnog mjerenja. Otvoren i vidljiv graf ponovno provjerava lokalnu reviziju svakih 30 sekundi, nakon povratka veze ili pri osvježavanju. HTTP 304 čuva postojeći prikaz. Nema Garminova poziva prilikom čitanja grafa.
- Sinkronizacija aktivnosti. Na zahtjev korisnika dnevni limit je podignut s 96 na 256. Svaki početak zauzima termin prije mrežnog rada. 86 400 / 256 daje 337,5 sekundi između početaka. Ne nadoknađuj propuštene termine. Ponoć po UTC-u mijenja brojilo, zadržava razmak i aktivne zabrane. Rezervacija se čuva u privatnom stanju radnika. Potrošnja tekućeg dana ostaje evidentirana. Stvarna učestalost može biti niža zbog praznog reda, drugih poslova i odgoda.
- BE-R2-01. Vrijeme provjere endpointa, zadnje potvrđeno primanje svake metrike i datum njezina mjerenja vode se odvojeno. Za stare zapise bez vremena uspjeha Chronica ne izvodi se vrijeme iz omjera.
- BE-R2-02. Priznaj valjane izvorne watchRpe i watchFeel, uključujući nulu. Jednokratno provjeri već migrirane sažetke označene unchecked. Oprema sama ne potvrđuje cijeli sažetak.
- OL2-01. Nakon potvrđenog povezivanja ili opoziva Runna plana druge kartice dobivaju nasumičnu oznaku putem lokalne pohrane. Svaka obnavlja vlastiti aktivni tjedan bez odbacivanja skice. Neuspješan upis ne šalje signal. Provjera verzije na poslužitelju ostaje aktivna.
- OL2-02. Naslov zatvorene laboratorijske povijesti sadrži i ustanovu. Grupiranje, velika i mala slova u jedinicama, nule i izvorni rasponi ostaju očuvani.
- NUT-R2-01. Puna OFF marka može sadržavati postotak. Postotak proizvoda i dalje razlikuje 1 %, 1,5 % i 10 %.

## Provjere

- OL2-T1 čeka završetak otvaranja laboratorijske arhive prije provjere 27 izvornih oznaka. OL2-T2 provjerava aktivne prikaze Pregleda, prečace, promjene dana, pokušaje nakon greške, prikaz grafova i geste.
- TL2-T1 provjerava izbor između tri Runna termina i tjedne kilometre. TL2-T2 koristi puna pristupačna imena i provjerava sadržaj CSV-a. TL2-T3 razlikuje nepouzdanu arhivu od nule i provjerava oporavak. TL2-T4 provjerava odgovor dok je miš pritisnut, otpuštanje, povlačenje i tipkovnicu.
- Sintetički podaci i odvojene baze. Prošlo je 118 Python provjera zahvaćenih područja, 20 provjera izdavanja i 11 JS testova VO₂. Vite i svelte-check prošli su uz upozorenje Vitea o veličini paketa. Simuliran je puni dan s 256 termina, prethodno potrošenih 96, prelazak preko ponoći, restart i prekid.
- Playwright bez automatskih ponavljanja. VO₂ 36/36 u dva prolaza kroz Chromium, Firefox i WebKit. Aktivnosti 15/15. Pregled i Laboratorij 85 prolaza i jedan preskok WebKit simulacije dodira koja traži Chromium CDP. Integrirani Chromium 48/48. Skupovi se preklapaju. Za WebKit simuliran je nepromijenjen odgovor s jednakom oznakom jer presretanje ne može proizvesti 304. Stvarni uvjetni odgovor provjeren je zasebno u API testu.
- Prva pokretanja otkrila su dvostruko čitanje dovršene VO₂ povijesti, utrke pri promjeni datuma i prerano slanje tipke tijekom nastavka rada. Ispravci su provjereni ponovnim izvođenjem.

- Produkcija nakon restarta. Na lokalnoj i Tailscale adresi provjereno je po 193 datoteka, OpenAPI i uvjetno čitanje VO₂ bez tijela odgovora (304). Brojilo aktivnosti zadržalo je 96 od 256. Jedna odobrena početna provjera VO₂ prošla je provjeru profila i završila statusom empty. Nema potvrđene točke za traženi datum. Obje adrese čuvaju prethodnu točku i prikazuju prazninu za provjereni dan.

## Otvoreno

Nije provjeren fizički telefon ni cijeli dan na stvarnom Garminu. Kad preglednik zabrani lokalnu pohranu, druga kartica zahtijeva ručno osvježavanje. Trčanje ne jamči da će Garmin objaviti novu procjenu.

## Izvori

app.py, server.py, studio_diagnostics.py, studio_analytics/activity_sync.py, run_queue.py, hill_sync.py, vo2_dated_archive.py, load_ratio_history.py, frontend/src/vo2/localArchive.ts, frontend/src/overview/weekApi.ts, frontend/src/training/navigation.js, frontend/src/legacy/dashboard.ts, frontend/src/lib/foodSearch.ts, tests/test_activity_vo2.py, tests/test_activity_sync.py, tests/test_vo2_dated_read_only.py, tests/vo2-refresh.test.mjs i pripadajući tests/e2e scenariji. Razvojna pravila u METODE_RAZVOJA.md.

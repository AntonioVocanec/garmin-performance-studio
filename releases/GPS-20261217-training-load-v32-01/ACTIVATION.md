# Trening & Load V3.2 · GPS-20261217-training-load-v32-01

Aktivirano 2026-12-17T21:13:01+01:00 na osnovi GPS-20261217-nutrition-planner-goal-02 (de09d3cffbd8c7e8df0a148c278bdae64932dc81). Implementacija 9c542fce22c1ce5198ccca04705fece7eb96fe20.

## Podjela funkcija

Aktivnosti vode na odabrano trčanje u Analizi za detaljne uvjete, vjetar i usporedbu dijelova istog trčanja. Moja izvedba zadržava osobne procjene, povijest i dohvat mjerenja. Unos tijekom trčanja uređuje se u Analizi. Usporedbe preuzimaju ručni odabir para, uz kontekst rute, polovica, prehrane i ekonomičnosti kada su dostupni. Analiza može poslati A ili A i B s datumima i identifikatorima. Provjeravaju se vraćeni identiteti i datumi. Prikazane razlike između odabranih trčanja u tablici i splitovima slijede A − B. Negativna razlika tempa znači brže trčanje A. Ugovor izvornog API-ja ostaje isti.

Opterećenje prikazuje zbrojeve tjedna i sljedeći termin uz prijelaz u puni Plan. Za raniji datum unutar tjedna izostavljen je kasniji rezultat i ostatak do cilja. Trendovi prate dugoročne rezultate. Moja izvedba odvaja osobne usporedbe od ukupnog volumena i povezuje procjenu s alatom Spremnost.

## Provjera i granice

Python testovi trčanja 408/408, Node 43/43, Svelte bez pogrešaka i upozorenja. Playwright 261/261 u integraciji te 69/69 s aktivnim resursima. Chromium, Firefox i WebKit sa simuliranim podacima, bez fizičkih uređaja. Provjereno svih 15 odredišta na 390 i 1366 px. Nisu obavljani probni upisi u osobne Garmin i Runna podatke. Obje produkcijske adrese vratile su svih 190 očekivanih datoteka. API nepromijenjen, SQLite 21, bez migracije ili restarta. Prethodni statički resursi sačuvani su za otvorene stranice.

Zasebna provjera izvornog tima Analize nakon popravka prikaza unosa prošla je 12/12 u WebKitu. Širi paralelni prolaz izvornog tima imao je 215/216 uz istek čekanja na prozor kviza u WebKitu. Ponavljanje tog scenarija prošlo je 3/3 serijski i zatim u objedinjenu provjeru uključen je isti scenarij u sva tri preglednika. U integracijskoj provjeri service worker bio je blokiran. Provjere ručnog odabira i povratka izvedene su uz simulirani API.

## Povrat

Uz zasebno odobrenje provjeriti aktivno izdanje i SHA-256 skripte u manifestu. Ako je ovo izdanje još aktivno, pokrenuti backups/GPS-20261217-training-load-v32-01/restore-index.py iz glavne kopije i ponovno provjeriti oba ulaza prema prethodnom manifestu. Git povrat voditi zasebnim revertom uz očuvanje novijih izmjena.

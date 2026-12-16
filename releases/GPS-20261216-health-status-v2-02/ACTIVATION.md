# Health Status V2 u postojećoj kartici Trening & Load

**GPS-20261216-health-status-v2-02 · DEPLOYED & VERIFIED**

Korisnik je izričito odobrio individualnu produkcijsku aktivaciju i Git push u izvornom razgovoru. Izvor `71da871fe7612d11cfaad49251ddbac9b5b84f5c` nastavlja se na `c3ea24ad751e858e1740a6bfc1e9c64c6f40afe4`. Prethodno izdanje [GPS-20261216-hill-score-v2-02](../GPS-20261216-hill-score-v2-02/ACTIVATION.md) uključuje Hill Score V2 iz commita `238c907c9cc640fa30852d951ef97fcc4b34cf70`. Taj je commit predak kandidata i svi njegovi izvorni SHA-256 sažeci iz manifesta ostali su jednaki. Sačuvani su Pregled V1 i Nutrition Intelligence V6. [Manifest](release-manifest.json) i [provjere](verification.json) sadrže tehničke rezultate bez osobnih mjerenja.

## Opseg i zaštite

Kandidat mijenja četiri datoteke u `frontend/src/healthStatus/`, pripadajući Playwright test i [opis alata](../../HEALTH_STATUS.md). Zadržani su izvorna navigacija, identifikatori, ugovor API-ja, osvježavanje i offline izvoz. Omotači `.night-report` i `.hill-v2` razdvajaju stilove. Simulacija više ne mijenja prikazane stvarne vrijednosti, sažetak i graf. Ispravljena je skala za negativne temperature. Oznake zaštite za oba alata ostaju u izvoru i lokalnim uputama. Zajednički probni okvir Trening & Load V2, privatni izvozi i privremene skripte ne ulaze u izdanje.

## Izolirane provjere

- Prošlo je 899 Python testova, 11 Node testova i 105 Playwright scenarija za Health Status i Hill Score. U svakom od tri preglednika prošlo je 20 scenarija za Health Status i 15 za Hill Score. Prošlo je i 270 kombinacija pet pokazatelja, tri razdoblja, šest širina i tri preglednika. Korišteni su izolirana testna baza, kontrolirani odgovori i poslužitelj statičkog paketa bez proxyja prema produkciji. Service worker bio je blokiran u automatiziranim preglednicima.
- Prvi Node prolaz nije pronašao ogledni Hill Score HTML. Nakon pripreme oglednog izvoza izvornom skriptom cijeli je paket prošao. Provjera tipova nema grešaka ni upozorenja. Vite build je prošao uz upozorenje o veličini dijela zajedničkih paketa.
- U dodatnoj provjeri navigacije Hill Scorea, Running Economy i Training Readinessa prošlo je 14 od 15 scenarija iz prvog pokušaja. Nakon klika na dan kalendara Training Readinessa u WebKitu na 390 px detalj je ostao skriven. Dva izolirana ponavljanja na prethodnom paketu i dva na kandidatu prošla su. Uzrok nije potvrđen. Drugi zaštićeni alati nisu mijenjani.
- Sačuvano je postojeće unutarnje pomicanje trake prečaca. Test provjerava da se traka ne proširi otvaranjem alata, da je poveznica vidljiva i da nema vodoravnog preljeva stranice. Na 390 px širine svih pet naziva i vrijednosti jednake su u oba redoslijeda otvaranja. Fizički uređaji nisu testirani.

## Aktivacija i provjera nakon prebacivanja

Na oba pristupa prethodno je provjereno svih 189 datoteka Hill Score izdanja. Nakon provjere paketa dodani su novi resursi, a ulazni HTML zamijenjen je atomski. Poslužitelj nije ponovno pokretan. Lokalno i preko privatnog HTTPS pristupa provjereni su svih 189 datoteka novog izdanja, 52 dodatna resursa prethodnog paketa i 161 nepromijenjena API ruta.

Chromium je na 1366 i 390 px prošao po 18 koraka, uključujući istodobni prikaz oba alata, osobni profil uspona, Pregled, druge zaštićene alate, Laboratorij i Nutrition Intelligence. Na oba pristupa uz blokirane upise uspoređeno je po 280 kombinacija datuma i pokazatelja s API odgovorima, uključujući mjerenja, stanja i granice. Provjereni su povijest odstupanja, simulacija i povratak, ponovno učitavanje, Garmin, Runna kalendar i arhiva. Nije bilo HTTP pogrešaka, pogrešaka stranice ili vodoravnog preljeva.

SQLite v21 prošao je provjeru integriteta i stranih ključeva. Usporedba svih 53 tablice pri aktivaciji nije otkrila promjenu. Nakon otvaranja aplikacije promjene su utvrđene u sedam tablica sinkronizacije i povijesti navedenih u rezultatima. Preostalih 46 tablica, uključujući svih 31 tablicu Prehrane, ostalo je jednako. Sačuvane su sve 23 nepraćene produkcijske datoteke.

## Povrat na Hill Score V2

U lokalnoj produkcijskoj mapi `backups/GPS-20261216-health-status-v2-02/` spremljeni su provjereni paketi prije i nakon izmjene, prethodni izvor, HTML, manifest, patch i skripta. Za povrat prvo potvrditi da nema novijeg aktivnog izdanja. Iz korijena glavne kopije pokrenuti

```powershell
py -3.14 -B backups/GPS-20261216-health-status-v2-02/deliver.py rollback
```

Skripta provjerava identitet aktivnog frontenda, sadržaj paketa i resurse prethodnog izdanja, vraća prethodni HTML i provjerava posluživanje na obje adrese. Povrat ne mijenja bazu. Trajni povrat izvornog koda zahtijeva zaseban Git revert implementacije. Povrat na aktivnom sustavu nije izvođen.

# GPS-20261210-overview-start-01

## Prikaz

Pri hladnom otvaranju Pregleda dnevni se podaci iscrtaju prije učitavanja modula „Današnji trening” i doprinosa oporavku. Oba se modula zatim učitaju nakon prve slike, bez dodatne korisničke radnje. Izravna poveznica na odluku dovodi korisnika do odjeljka i otvara ga prema postojećem pravilu. Običan ulazak drži ga zatvorenim i bez analitičkog zahtjeva. Početno osvježavanje Garminovih podataka i prognoze te ulazak izravno u Prehranu slijede postojeći put.

## Mjerenje

Izolirani Chromium, isti sintetički izvori i odgovor Pregleda odgođen 160 ms, nov kontekst bez service workera pri svakom pokretanju. Osam mjerenja po buildu i uvjetu. Stari i novi build naizmjenično su učitavani redoslijedom A–B–B–A. Kraj mjerenja je dvostruki requestAnimationFrame nakon dashboard:initial-ready i uklanjanja početnog stanja, uz vidljivu dnevnu karticu.

| Uvjet | Prethodni medijan | Novi medijan |
| --- | ---: | ---: |
| Desktop 1366 × 768 | 297,4 ms | 324,2 ms |
| Mobilni prikaz 390 × 844 | 327,1 ms | 280,6 ms |
| Mobilni prikaz, CPU 4× sporiji | 1.568,9 ms | 1.526,8 ms |
| Mobilni prikaz, 80 ms mrežno kašnjenje | 814,5 ms | 744,7 ms |

Prije prikaza je učitano 13 resursa umjesto 19, odnosno 124.796 umjesto 136.436 bajtova kodiranog prijenosa. Svi uvjeti imaju tri lokalna API zahtjeva do testiranog odabira podsekcije. Ranija naizmjenična proba istog načina odgode na kandidatu prije završne zaštite za izravan ulaz u Prehranu dala je brži desktop, ali sporiji prikaz na simuliranoj sporoj mreži. Ušteda u početnom prijenosu ponovila se u obje probe. Rezultati opisuju sintetički lokalni benchmark i desktop ubrzanje nije potvrđeno.

## Povrat

Konzistentna kopija baze, stari izvor, frontend i manifest pohranjeni su u backups/GPS-20261210-overview-start-01. Za povrat provjeriti kontrolne zbrojeve prethodnog paketa GPS-20261210-ui-messages-01, atomski vratiti prethodnu ulaznu stranicu i zadržati hashirane datoteke obaju izdanja. Korisnički se podaci kod povrata frontenda čuvaju u aktivnoj bazi. Potvrditi lokalni i Tailscale pristup te evidentirati povrat u Gitu.


## Verifikacija

- Izvorni commit e857b026dfeb613fde8dfefdb7239d9e7c015450. Typecheck 0 pogrešaka i 0 upozorenja. Produkcijski build uspješan. 278 backend provjera.
- Puni Chromium paket 287 prolaza u prvom prolazu i prolaz ispravljenog novog testa na istom aplikacijskom buildu. Ciljani Firefox 36 prolaza i prolaz istog ispravljenog testa. Početno očekivanje da izravna poveznica drži odjeljak zatvorenim ispravljeno je prema postojećoj semantici otvaranja. Pokriveno je sedam veličina viewporta uz dodatne scenarije tipkovnice, promjene datuma i povratka.
- Na prvom produkcijskom prolazu zabilježena su dva lokalna čitanja otvorenog odjeljka. Provjera ponovljena s praćenjem objava podataka, jer otvoreni odjeljak osvježava nalaz kad stigne nova snimka. Na oba provjerena pristupa po jedno čitanje, nijedno nakon zatvaranja, bez API upisa i HTTP pogrešaka. Provjerena sva četiri modula i redoslijed preuzimanja analitičkih modula.
- Lokalno i preko Tailscalea po 104 kontrolna zbroja, health prolazi. SQLite integrity_check prolazi, bez povreda stranih ključeva, sačuvane postojeće nutritivne tablice i ključevi arhive. Stari tab zadržao je nespremljeni tekst i učitao odgođenu usporedbu iz prethodnog izdanja. Fizički uređaji ostaju OPEN.

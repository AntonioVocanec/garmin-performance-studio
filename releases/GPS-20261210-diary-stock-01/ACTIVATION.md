# Postavka dnevnika za preniske zalihe

Izdanje `GPS-20261210-diary-stock-01` koristi aplikacijski commit `c45a4cb0cf6bf6282054059d55c9a9dce17750e3`. Prethodno je bilo aktivno izdanje `GPS-20261210-lab-swipe-01` s verifikacijskim commitom `250a67ec1c26d5fdb1502dd7112a204943b7af2f`.

## Korištenje

Pod Prehrana → Moj dan → Profil i ciljevi prehrane, u skupini Dnevnik prehrane, prekidač „Zanemari upozorenje o preniskim zalihama” sprema se odmah. Za postojeći profil bez te postavke i novi profil početna vrijednost je isključeno. Postavka vrijedi za profil na svim uređajima i mijenja se zasebno od datiranih nutritivnih ciljeva.

Poslužitelj provjerava postavku unutar transakcije za unos namirnice, recepta ili porcije, ispravak količine, evidentiranje planiranog ili pripremljenog obroka, ponavljanje prethodnog obroka i unos sa slike koji troši zalihu. Uz uključen prekidač korisnik potvrđuje sam unos samo jednom. U dnevniku se prikazuje puna evidentirana količina, a sa zalihe se skida raspoloživa količina. Zapis manjka ostaje spremljen. Oznaka „Zalihe su bile preniske” postaje vidljiva i za ranije unose kad se prekidač isključi.

Pregled minimalnih zaliha, raspoloživost sastojaka za kuhanje, kupovina i ograničenje AI recepta na raspoložive sastojke imaju zasebnu namjenu. Postavka je ograničena na unos u dnevnik. Spremanje koristi postojeći profil i provjeru verzije. Izdanje ne zahtijeva migraciju.

## Provjera završnog izdanja

- Typecheck ima 0 pogrešaka i 0 upozorenja. Produkcijski build i 278 backend testova prošli su u izoliranoj kopiji. Puni Chromium paket imao je 281 prolaz, ciljani Firefox 21.
- Dodatni integracijski scenarij prošao je na 390 CSS px u oba preglednika, svaki nad zasebnom QA bazom sa sintetičkim unosima. Namirnica, recept i ponavljanje prijašnjeg obroka spremili su se u tri uspješna zahtjeva. Dnevnik je imao tri unosa, ukupno 160 kcal i zabilježene manjkove. Oba načina spremanja su provjerena. Nakon isključivanja prethodni su manjkovi ponovno bili vidljivi, a pokušaj novog unosa s manjkom tražio je potvrdu.
- U dodatnom backend slučaju unos od 50 g uz zalihu od 15 g zabilježio je manjak od 35 g. Ponovljeni zahtjev sa istim ključem vratio je isti obrok. Provjereni su i ispravak recepta, unos iz fotografije, realizacija pripremljenog obroka, očuvanje ciljeva te odbijanje zastarjele verzije profila.
- U prvim probama prilagođena su tri očekivanja testova. Spremljeni decimalni cilj uspoređen je po vrijednosti. Test ponovnog otvaranja zatvorio je dijalog prije osvježavanja jer aplikacija obnavlja otvorene dijaloge. Dodatni scenarij birao je hranu pretragom i kad je prikazan popis nedavnih namirnica. Pogođene provjere ponovljene su nad završnim buildom.
- Aktivacija je koristila provjerenu kopiju i postojeći Windows zadatak za ponovno pokretanje poslužitelja. Lokalni i Tailscale pristup prošli su provjeru svih 92 resursa, registrirane rute, stanja prekidača prema spremljenom profilu, dnevnika, odabira namirnice, recepata, prethodnih obroka i četiri glavna modula. U tim scenarijima bilo je 0 API upisa, 0 pogrešaka stranice i 0 HTTP pogrešaka. Prethodno otvoreni tab zadržao je nespremljeni tekst i učitao odgođeni modul.
- SQLite provjera integriteta prošla je uz 0 povreda stranih ključeva. Usporedba s kopijom potvrdila je sadržaj 30 nutritivnih tablica i prethodne ključeve u deset ostalih tablica. Fizički telefon ostaje neprovjeren. Mobilni prikaz provjeren je u pregledniku.

## Povrat

Kopija baze, prethodni izvor, prethodni frontend i manifest spremljeni su u `backups/GPS-20261210-diary-stock-01`. Za povrat provjeriti prethodni paket prema `previous-manifest.json`, zaustaviti Windows zadatak Garmin Performance Studio i potvrditi zaustavljanje pripadajućeg procesa na portu 8787. Vratiti prethodne runtime datoteke iz `previous-source` prema popisu `backendFilesSha256`. Atomski vratiti prethodni `index.html`. Zadržati hashirane datoteke obaju izdanja i trenutačnu korisničku bazu. Pokrenuti isti zadatak te provjeriti health, resurse i glavne module lokalno i preko Tailscalea. Evidentirati povrat u Gitu.

# Osvježavanje Garminovih podataka

Aktivno izdanje `GPS-20261210-source-refresh-01` koristi aplikacijski commit `4e7efdb7bfd4611f76b3cf44a9d2e52a5d9dbbe5`. Polazište je verificirano izdanje `GPS-20261210-session-resume-01` na grani master pri commitu `78b3772eb272d2abaaec185386f7fcfad15378ee`.

## Što korisnik dobiva

Pregled i Laboratorij spajaju Garminove dnevne izvještaje s izmjerenim točkama detaljnog zapisa odabranog dana. Posljednja točka ima svoje vrijeme mjerenja i vrijeme uspješnog dohvata pripadajućeg izvora. Poslužitelj provjerava datum u Zagrebu, opis stupaca, status mjerenja i raspon vrijednosti. Isti timestamp pojavljuje se jednom, uz prednost detaljnog mjerenja. Dnevni izvještaj ostaje dostupan kada detaljni niz izostane. Sažetak koji sadrži samo posljednju vrijednost ne dobiva izmišljeno vrijeme uzorka.

Pri ulasku aplikacija učitava podatke potrebne otvorenom modulu. Pri povratku provjerava rok predmemorije. Prvi odgovor može prikazati dostupne izvore dok preostala čitanja još traju. Nastavak je vezan uz datum i skup pokrenutih zahtjeva. Ima ograničeno trajanje i dijeli postojeće poslove. Ručno osvježavanje potrošnje u Prehrani prosljeđuje namjeru osvježavanja Garminovu koordinatoru. Izvori zadržavaju prethodna ograničenja učestalosti, cooldown i posljednji raspoloživi zapis.

## Završna provjera

- Backend je prošao 276 testova. Provjera tipova završila je s 0 pogrešaka i 0 upozorenja. Produkcijski build prošao je u izoliranoj kopiji.
- Chromium je obuhvatio 278 scenarija u četiri skupine. Prvi prolaz treće skupine imao je prekid lokalne HTTP veze pri čitanju verzije recepta na 320 px. Cijela ta skupina ponovljena je na istom buildu uz zasebnu QA bazu, svih 69 scenarija prošlo je. Ciljani Firefox imao je 28 prolaza i dva preskočena scenarija specifična za Chromium.
- Usporedba hladnog otvaranja Pregleda imala je osam ponavljanja po buildu, naizmjenično, uz Chromium na 390 × 844 px i iste sintetičke odgovore. Mjerenje je završilo kada je Pregled označen kao spreman i početni indikator uklonjen. Medijan prethodne verzije bio je 335 ms, nove 331 ms. Obje su imale jedan početni zahtjev za dashboard i nula dodatnih zahtjeva pri brzom povratku.
- Produkcijski preglednik potvrdio je detaljni izvor, oba vremena, sva četiri modula i nula dodatnih čitanja dashboarda pri brzom povratku na obje adrese. Ručno osvježavanje provjereno je lokalno. Kartica otvorena prije aktivacije zadržala je tekst i učitala odgođeni modul. Oba pristupa prošla su health i SHA-256 provjeru svih 92 aktualna i 20 prethodnih resursa.
- SQLite provjera integriteta prošla je uz nula povreda stranih ključeva. Usporedba s kopijom potvrdila je sadržaj 30 nutritivnih tablica i očuvanje prethodnih ključeva u deset ostalih. Nije bilo migracije.
- Fizički telefon i sinkronizacija sata s Garmin Connectom ostaju otvoreni za provjeru na uređaju. Na telefonu otvoriti Pregled, usporediti vrijeme uzorka s Connectom, vratiti se iz pozadine i provjeriti oba vremena nakon što Garmin objavi sljedeće mjerenje.

## Povrat

Provjerena kopija baze, prethodni frontend i izvor, oba manifesta i ZIP provjerenog builda nalaze se lokalno u `backups/GPS-20261210-source-refresh-01`. Za povrat provjeriti prethodni paket prema njegovu manifestu. Zaustaviti zadatak Windowsa `Garmin Performance Studio` i potvrditi zaustavljanje pripadajućeg procesa na portu 8787. Iz prethodnog izvora vratiti runtime Python datoteke navedene u polju `backendFilesSha256` novog manifesta. Vratiti prethodni HTML atomskom zamjenom i ostaviti hashirane resurse obaju izdanja. Ponovno pokrenuti isti zadatak te provjeriti health, resurse i module na lokalnoj i Tailscale adresi. Zadržati aktivnu korisničku bazu. Evidentirati povrat posebnim Git commitom.

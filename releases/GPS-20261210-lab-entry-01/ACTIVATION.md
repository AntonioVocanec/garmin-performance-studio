# GPS-20261210-lab-entry-01

## Promjena

Dok čekamo dopunu dnevnih Garminovih podataka, Laboratorij i Trening & Load odmah prikazuju već dostupnu snimku za odabrani datum. Pri ulasku u Laboratorij pokreću se njegovi postojeći izvori, među kojima su dnevnik, Garmin profil i temperatura kože ako već nije zatražena. Dijele se postojeći glavni zahtjev i pravila predmemorije. Nema dodatnog prisilnog osvježavanja.

## Reprodukcija i provjera

U QA-u je drugi odgovor rute /api/dashboard namjerno zadržan nakon dostupne prve snimke. Stari build nije ispunio prikaz datuma u Laboratoriju unutar 3,5 sekunde, dok je dopuna još bila zadržana. Novi build prikazuje isti datum u Laboratoriju i Trening & Load prije puštanja dopune. Instrumentacija potvrđuje ukupno dva zahtjeva ruti /api/dashboard, prvi i dopunu, uz po jedan zahtjev za dnevnik, profil i temperaturu kože. Višestruki prijelazi između ta dva modula ne povećavaju broj zahtjeva.

Raniji timeout grafikona temperature kože nije ponovno dobiven lokalno ni preko Tailscalea. Reproducirani propust odnosi se na prebacivanje modula uz nezavršeni glavni dohvat.

## Povrat

Prethodno aktivno izdanje je GPS-20261210-overview-start-01. U backups/GPS-20261210-lab-entry-01 spremljeni su konzistentna kopija baze, izvor, frontend i manifest. Za povrat provjeriti kontrolne zbrojeve prethodnog paketa, atomski vratiti prethodnu ulaznu stranicu i zadržati hashirane datoteke obaju izdanja. Potvrditi lokalni i Tailscale pristup te evidentirati povrat u Gitu. Baza ostaje na trenutačnim korisničkim podacima.


## Verifikacija

- Izvorni commit 96a14e10b12dbe66e0365743c32e1067ef678d87. Produkcijski build uspješan. Typecheck 0 pogrešaka i upozorenja. 278 backend testova, 289 scenarija punog Chromium paketa te 19 ciljanih scenarija u Firefoxu. Reprodukcija na prethodnom buildu i provjera ispravka na završnom buildu sa sintetičkim izvorima.
- Lokalna i Tailscale provjera po 104 resursa. Na obje adrese potvrđeni datum prikaza, pristup svim modulima, graf temperature kože unutar sadržaja te po jedno čitanje dnevnika, profila i temperature. Bez prisilnih dohvata, HTTP pogrešaka ili korisničkih upisa tijekom provjere.
- SQLite provjera integriteta i stranih ključeva prolazi. Očuvane su prethodne nutritivne tablice i ključevi arhive. Stari tab zadržao je nespremljeni tekst i učitao odgođenu usporedbu. Fizički uređaji ostaju OPEN.

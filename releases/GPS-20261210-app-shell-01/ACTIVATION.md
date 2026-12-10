# Aktivacija integriranog App Shella

Aplikacijski izvor je b16370037443414f647c89e275da80f4bc52e5f7. Pregledani UI kandidat bio je 911a987cf4d7e93565adf96becdb87de5406a5b8. Prethodna produkcija bila je GPS-20261210-decision-freshness-01, izgrađena iz 23047b64f480e3c9879198108411042f104f94c0, dokumentirana na 7d597c97c7eb65bb69aee954642268b6826fd928.

## Završne promjene

Naslov skupine Pregled → Trening obuhvaća Današnji trening i Sljedeće planirano trčanje. Formatiranje mikronutrijenata zadržava do tri decimale, uklanja nepotrebne završne nule i označava pozitivne vrijednosti manje od 0,001. Referenca ili korisnikov datirani cilj dolazi iz postojećeg zapisa. U QA primjeru B12 iznosi 3,125 µg od 2,5 µg (125 %). Vitamin C prikazuje najmanje 21,5 mg od 80 mg. Omjer je 26,875 %, a postojeće pravilo za donju granicu prikazuje najmanje 26 %.

## Verifikacija završnog artefakta

- Svelte typecheck prošao je s 0 pogrešaka i upozorenja. Produkcijski Vite build prošao je. Backend je prošao 274 testa.
- Puni Chromium završio je kroz četiri izolirane baze, 66 + 66 + 65 + 65 = 262 prolaza. Tijekom prvog prolaza dva testa očekivala su stare zaokružene vrijednosti. Ispravljene provjere očekuju 7,5 mg magnezija i 2,5 mg vitamina C po porciji.
- Ciljani Firefox paket imao je 32 prolaza. Dodatno su prošli preciznost mikronutrijenata, 12 scenarija fotografija i recepata te završnih 9 navigacijskih scenarija. Ovi prolazi dijelom se preklapaju. Obuhvaćeno je sedam zadanih veličina viewporta.
- Snimke završnog builda potječu iz sintetičkog QA. Nova mjerenja vremena otvaranja nisu provedena. Tablica u APP_SHELL.md pripada kandidatu 911a987. Mjerenje izbornika počinje neposredno prije klika i završava na vidljivosti dijaloga. Spremnost tražilice i dekodiranje slika nisu dio tog uvjeta. Uzrok razlike ostaje neutvrđen.
- Nakon restarta produkcijskog Windows zadatka provjerena su oba pristupa, četiri kombinacije pristupa i preglednika, HTML i svaki od 91 zapisa manifesta. Potvrđena su još 23 resursa prethodne verzije na oba pristupa. Otvoreni stari tab zadržao je nespremljenu pretragu i naknadno učitao modul usporedbi te odluku. Provjera postojećeg fotozapisa dekodirala je sliku na oba pristupa. Brojevi u nutrition-smoke.json odnose se na postojeći produkcijski dan. Izvorna slika i zdravstveni podaci ostaju privatni.
- PRAGMA integrity_check vratio je ok. Povreda stranih ključeva bilo je 0. Usporedba svih tablica našla je jedino redovne promjene vremena sinkronizacije navedene u local-activation.json. Nova aplikacija koristi shemu 18.
- Fizički Android/iPhone ostaje OPEN. Naknadna provjera obuhvaća stvarnu tipkovnicu, zadnju dostupnu akciju, geste, orijentaciju i povratak iz pozadine.

## Točka povrata

U produkcijskom direktoriju backups/GPS-20261210-app-shell-01 nalaze se provjereni pre-activation.sqlite3, previous-live-dist, previous-source.zip, previous-manifest.json i verified-frontend.zip. Za povrat ovog izdanja:

1. Potvrditi da je aktivan upravo ovaj build. U slučaju novijeg izdanja upotrijebiti njegovu točku povrata.
2. Provjeriti SHA-256 datoteka previous-live-dist prema previous-manifest.json. Zaustaviti Windows zadatak Garmin Performance Studio i provjeriti da je ugašen njegov proces server.py na portu 8787.
3. Vratiti prethodne runtime module nutrition/ai.py i nutrition/garmin_adapter.py iz previous-source. Vratiti prethodne bajtove manifest.webmanifest, service-worker.js i icons/garmin-studio.svg te atomski zamijeniti dist/index.html prethodnim HTML-om. Ostaviti hashed resurse obiju verzija za već otvorene tabove. Aktivna SQLite baza nastavlja sadržavati i zapise nastale nakon aktivacije.
4. Ponovno pokrenuti isti zadatak. Provjeriti /api/health, HTML, sve hashove prethodnog manifesta i glavne module lokalno i preko Tailscalea. Evidentirati povrat u Gitu zasebnim revertnim commitom uz očuvanje korisničkih datoteka. Povrat korisničke baze zaseban je postupak oporavka podataka.

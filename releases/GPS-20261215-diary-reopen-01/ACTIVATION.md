# GPS-20261215-diary-reopen-01

Izvorni commit `8a2ff33e7e461b305c7f7e8d48e8333d966b6942`. Prethodno izdanje `GPS-20261215-entry-keyboard-02` na `8e46303c4fc5bab78efbc1f26fdd22b2c7495ee1`.

## Ponovno otvaranje dnevnika

Prije popravka prekidač je mijenjao stanje uz stalan tekst „Dnevnik je potpun”. Automatske doze ostajale su uzete i nakon osvježavanja. Sada prekidač prikazuje stvarno stanje. Izričitim otvaranjem dnevnika aplikacija poništava samo neizmijenjene automatske potvrde za taj datum, uklanja njihov doprinos i vraća stvarno oduzete količine. Evidencija operacija pamti ID i reviziju doze. Ručno potvrđene, izmijenjene i preskočene doze te stariji zapisi bez sigurnog podrijetla ostaju sačuvani. Ponovno zaključivanje koristi aktualni raspored. Nema migracije ni retroaktivnih upisa.

## Provjera završnog builda

- Neovisna reprodukcija u Chromiumu na sintetičkoj bazi prije popravka i ponovljena provjera na svježoj bazi nakon popravka. Prošlo je 237 provjera na osam točaka, dva ciklusa i tri osvježavanja. U testu je zaliha išla s 9 na 7 pa na 9 kapsula, magnezij sa 100 na 300 pa na 100 mg, hrana je ostala na 100 kcal.
- Typecheck bez pogrešaka i upozorenja, produkcijski build i 690 Python testova. Ciljani preglednički scenariji, svaki jednom po pregledniku, Chromium 41, Firefox 14, WebKit 3. Prvi WebKit prolaz otkrio je dvije utrke klika i promjene datuma u testu. Nakon završetka unosa datuma i čekanja odabranog dana svi su prošli u sva tri preglednika na istom buildu.
- Na produkciji provjereni su otvoren i potpun dan, stanje prekidača i dodataka, kartica vitamina, povratak na energiju, prethodno otvorena kartica i odgođeno učitavanje. Bez probnih upisa. Lokalno i preko Tailscalea provjereno je po 167 aktivnih datoteka, 40 resursa prethodne verzije i 149 API putanja.
- Integritet sigurnosne kopije i aktivne baze uredan, bez neispravnih stranih ključeva. Provjereno 52 tablica, bez nestalih ključeva i promjena prehrane ili dodataka.
- Fizički uređaj ostaje OPEN. Pri sljedećem redovnom zaključivanju provjeriti natpis i status planirane doze pa nakon otvaranja provjeriti povrat zalihe i ponoviti čitanje nakon osvježavanja.

## Povrat

Kopija baze, izvora, provjerenih datoteka i sintetičkih dokaza nalazi se u `backups/GPS-20261215-diary-reopen-01/`. Za izravan povrat iz ovog izdanja u produkcijskoj kopiji pokrenuti `py -3.14 -B backups/GPS-20261215-diary-reopen-01/deliver.py rollback`. Postupak vraća prethodne Python module i sučelje te ponovno pokreće servis. Uskladiti Git zasebnim povratnim commitom. Baza ostaje aktualna kako bi se sačuvali noviji unosi.

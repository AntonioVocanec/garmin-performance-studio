# GPS-20261216-label-icons-01

Izvorni commit `52aeef33decdbf88587a7fbc8cf2a64d17102b88`. Prethodno izdanje `GPS-20261216-drink-icons-01` na `ee18be53655e45646962479b265a3989055cff37`.

## Ikone s fotografije deklaracije

Jedan postojeći zahtjev uz privolu očitava i naziv, vrstu napitka i ambalažu. Aplikacija bira lokalnu ilustraciju. Monster ima vlastitu crno-zelenu limenku. Bez čitljive marke koristi se vrsta pića ili naziv iz obrasca. Korisnik prije spremanja može pregledati prijedlog. Ručni izbor u pregledniku zadržava prednost. Nema migracija ni promjena nutritivne metodologije.

## Provjera

- 769 Python testova. Provjera tipova bez pogrešaka i upozorenja. Produkcijski build s kontrolnim zbrojevima. Ciljani Playwright testovi u izoliranim bazama, Chromium 23, Firefox 9, WebKit 2.
- AI odgovor simuliran u QA. Provjereni su unos s barkodom i bez njega, prepoznavanje ikone, osobni naziv, ručni izbor i njegov povrat. Fizička kamera i stvarno očitanje fotografije Monstera ostaju OPEN.
- Produkcija na obje adrese, širine 862 i 390 px. Potvrđena je ikona za XIXO i pretraga te učitavanje Monster limenke bez upisa. Nema zabilježenih pogrešaka. Prethodna kartica zadržala je tekst pretrage i naknadno učitala Potrošnju.
- Po adresi je provjereno 172 aktivnih datoteka, 41 ranijih resursa i 153 API putanja te prisutnost polja labelIcon. Integritet baze i kopije uredan, bez neispravnih stranih ključeva. Provjereno 53 tablica, od toga 53 nepromijenjenih. Nema izgubljenih ključeva ni promjene zapisa prehrane.

## Povrat

Kopija baze, izvor, datoteke i snimke zaslona spremljeni su lokalno u `backups/GPS-20261216-label-icons-01/`. Za izravan povrat iz ovog izdanja u produkcijskoj kopiji pokrenuti `py -3.14 -B backups/GPS-20261216-label-icons-01/deliver.py rollback`. Postupak vraća prethodnu ulaznu stranicu i Python module, ponovno pokreće Studio i provjerava resurse na obje adrese. Uskladiti Git zasebnim povratnim commitom. Baza ostaje aktualna.

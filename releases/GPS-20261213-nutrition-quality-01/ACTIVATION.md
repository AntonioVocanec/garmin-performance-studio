# Nutrition Data Quality V2

Izdanje `GPS-20261213-nutrition-quality-01` aktivirano je 13. prosinca 2026. Aplikacijski commit je `78c1b922d0014fe4bee34cc1ae352556105c9d6d`. Prethodno izdanje je `GPS-20261213-run-position-01`, Git `6061fa7dadd99b337853ba83c3e12e7e38ca8a8b`.

## Opseg i dokazi

1. Provjereno je 103 aktivnih namirnica, od toga 31 USDA Branded s pretragom prema GTIN-u i dodatnom usporedbom 66 podudarnih prethodnih verzija. Samo je jedan proizvod imao dodatni podatak u starijim verzijama bez ostalih utvrđenih sukoba. Budući da aktualna objava ima prazno polje, podatak je samo u napomeni za provjeru.
2. Šest pojedinačno pregledanih proizvoda ima dopuštenu procjenu za nedostajuće mikronutrijente. Provjeravaju se FDC ID, opis i vrsta, izvorne vrijednosti pet polja i njihove jedinice, mjerna osnova i stanje. Zasebna veza na barkod isključuje dopunu. Specifične recepture, obogaćivanje i neusporedive osnove ostaju za provjeru.
3. Proširen je popis generičkih namirnica uz provjeru izvora. Za osam FNDDS zapisa provjeren je jedini sastojak mase 100 g i odgovarajući NDB. Za ulje FDC 748278 prikazana je procjena iz FDC 172336 odvojeno od izvornog podatka NLEA. Procjene se ne prenose u polja za uređivanje izvorne deklaracije.
4. Izračun koristi postojeće snimke, količine i porcije. Preskače se već pripisana dopuna. Ne mijenjaju se snimke dnevnika, ciljevi ni doze dodataka prehrani. Procjene iz fotografija ostaju odvojene. Uspoređeni su dnevnik, trendovi i povijesni doprinosi, uz zasebnu provjeru 12 doprinosa stvarno uzetih dodataka.
5. Vitamini i minerali imaju kraći prikaz, oznake ≥ i ≈, preciznije detalje i najveći poznati doprinos hrane. Prazan red dodataka se izostavlja. Za nove namirnice vide se dostupnost osnovnih vrijednosti, vlakana, broj mikronutrijenata i upozorenja o sastavu. Izričita nula se priznaje.
6. Prehrana → Zalihe → Katalog → Kvaliteta nutritivnih podataka filtrira aktivni katalog. Skupine se preklapaju. Broj za provjeru uključuje i nepotvrđenu definiciju UH. Za prikaz se koriste već učitani podaci.

Uspoređeno je svih 410 procijenjenih polja s pripadajućim USDA izvorima. Prije je bilo 217 polja za 24 namirnice, sada 410 za 40 namirnica. [USDA FoodData Central](https://fdc.nal.usda.gov/GBFPD_Documentation/) opisuje ograničenja deklaracija proizvoda. Nedostupna vrijednost ostaje nepoznata.

Privatna revizija nije u Gitu. U 23 dana među 107 evidentiranih unosa poboljšano je 12 izravnih unosa i 26 recepata. Broj praznina po sastojku i nutrijentu smanjio se s 4468 na 3238. Od 369 dnevnih zbrojeva pojedinačnih mikronutrijenata potpuna pokrivenost porasla je s 58 na 78. Potpuna pokrivenost može uključivati označenu procjenu.

## Provjera završnog artefakta

- Typecheck bez pogrešaka i upozorenja. Produkcijski build ima 164 datoteke. Kontrolni zbrojevi provjerenog builda odgovaraju neovisnom ponavljanju repro5. Dva prethodna ponavljanja nisu bila bajtno jednaka. Isporučen je upravo testirani build.
- 576 Python testova. Chromium je pokrio svih 259 različitih testova iz odabranih paketa prehrane, zaliha, dodataka i Pregleda V1. Od toga 252 u zajedničkom izvođenju, šest u zasebnim bazama i jedan offline test zasebno. Test kupovine prošao je nakon ponavljanja zbog ERR_NO_BUFFER_SPACE pri otvaranju stranice i ponovno u izdvojenoj skupini 9/9. Ciljani Firefox 36/36 i WebKit 13/13.
- Lokalno i preko Tailscalea provjereni su health, 164/164 datoteke i 40 prethodnih resursa izvan novog manifesta. Otvoreni tab sačuvao je upit i učitao odgođeni modul nakon aktivacije. Pregledničke provjere na 320, 390 i 862 px prošle su bez pogrešaka i pisanja nutritivnih zapisa. U provjeri cinka prilagođeno je zastarjelo očekivanje jer je ranija praznina sada popunjena. Broj stvarnih praznina provjeren je prema API-ju.
- Katalog na obje adrese odgovara QA projekciji. Svih 10 recepata zadržalo je sastojke i makronutrijente. Dnevničke projekcije odgovaraju unaprijed izračunatim kontrolnim zbrojevima. Integritet baze i kopije je uredan, bez povreda stranih ključeva. U 52 tablice nema izgubljenih ključeva. U sedam tablica izmijenile su se samo vremenske oznake osvježavanja i viđenja plana. Nema migracije.
- Fizički Android i iPhone ostaju OPEN. Provjeriti filtre, dugačke nazive, povratak iz uređivanja i otvaranje izvora mikronutrijenata na uređaju.

## Povrat

Kopija u direktoriju `backups/GPS-20261213-nutrition-quality-01` sadrži before.sqlite3, izvore, prethodni manifest, oba frontend arhiva i candidate.patch. Kod regresije ovog izdanja prije sljedeće isporuke iz korijena produkcije pokrenuti `py -3.14 backups/GPS-20261213-nutrition-quality-01/deploy.py rollback`. Skripta provjerava hash, vraća prethodni HTML i izmijenjene učitane Python module, ponovno pokreće servis i provjerava prethodne resurse. Novi modul ostaje neaktivan. Provjeriti stanje u Gitu prije idućeg izdanja. Baza i kasniji unosi ostaju sačuvani.

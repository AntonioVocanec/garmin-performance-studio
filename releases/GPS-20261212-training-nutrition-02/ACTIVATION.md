# Prehrana oko treninga

Izdanje **GPS-20261212-training-nutrition-02** koristi aplikacijski commit `781023eb6dd4d70bfc05d547ae9469d8df640941`. Prethodno aktivno izdanje bilo je [GPS-20261212-stock-polish-01](../GPS-20261212-stock-polish-01/ACTIVATION.md).

[Manifest isporuke](release-manifest.json) · [Rezultati provjera](verification.json)

## Korištenje

Otvori Prehrana → Trendovi → Prehrana oko treninga. Odaberi datum i, ako ima više trčanja, aktivnost. Zajedničko tumačenje povezuje tempo pri sličnom pulsu, puls pri sličnom tempu, prethodni dnevnik, san i prethodno opterećenje. Detalji prikazuju sastav referentne skupine i broj poznatih datuma. Dnevnik pripada prethodnom kalendarskom danu u Zagrebu. Ne zaključujemo kada je bio obrok.

U Povijest prehrane i oporavka otvori Obrasci prehrane i usporedivih trčanja. Tu su dostupni nazivnici, razlozi nedostupnosti i upareni datumi. Povijest ostaje na zahtjev. Bez odabranog trčanja koristi se Garminov podtip running. Novi izračuni čitaju lokalnu arhivu bez dodatnih Garmin, FIT ili AI zahtjeva.

## Pravila izračuna

- Za `training-nutrition-day-v2` prozor može biti 7, 28, 56 ili 84 dana. Automatski način zbraja broj različitih datuma ograničen na tri zasebno za tempo i puls. Kod jednake pokrivenosti uzima kraći prozor. Učinak i prehrana ne biraju prozor. Za ranije otvorene kartice zahtjev bez parametra `window` zadržava v1.
- Ostaju postojeća pravila usporedbe trčanja za isti podtip. Tempo se uspoređuje s medijanom, puls s prosjekom. Za isticanje tražimo tri datuma, razliku od najmanje 5 s/km ili 3 bpm i više od medijana apsolutnih odstupanja. Mješovit rezultat traži dva istaknuta suprotna smjera. Za zajednički prikaz prednost ima istaknuti pokazatelj, zatim prvi dostupan, redom tempo i puls. Dodatna usporedba dostupna je u detaljima.
- Runna se povezuje kada postoji jedan plan i jedno trčanje istog datuma te se udaljenost razlikuje najviše 10 % od plana. Vrstu daje postojeća klasifikacija naslova. Različite poznate svrhe ne miješaju se. Nepoznata svrha ne isključuje inače usporedivu aktivnost. RPE i osjećaj nakon aktivnosti čitaju se po ID-u, uz prednost Garminovu zapisu za svaki podatak zasebno. Ručni podaci posebno su označeni.
- Usporedba dnevnika koristi samo evidentirane unose i potvrđene dane s potpunim zbrojem za taj pokazatelj. Otkazani i nerealizirani planovi ostaju izvan zbroja. Evidentirani i usporedivi EU ugljikohidrati imaju zasebne skupine i medijane. EU dobiva prednost kada je razlika izračunljiva i ima barem jednaku pokrivenost. Različito računanje vlakana ostaje ograničenje dnevničke usporedbe. Isti se dnevnik broji jednom. Ranije trčanje istog dana može biti referenca izvedbe, ali ne ponavlja isti dnevnik ili san.
- `nutrition-recovery-performance-v2` aktivira se s `context=true`. U 28 ili 90 dana uparuju se različiti datumi trčanja istog podtipa, unutar sedam dana, uz razliku sna do jednog sata i prethodnog opterećenja do 20 % prosjeka tih vrijednosti. Nema procijenjenih zbrojeva. Za uključenu usporedbu na traci traže se potvrđeni uvjeti. Svaki datum ulazi jednom po usporedbi. Za prikaz smjera potrebno je najmanje pet parova, raspon od barem 14 dana i isti smjer u najmanje 80 % svih parova. Jednaki unosi i male razlike izvedbe ostaju neutralni. Različite usporedbe mogu koristiti ista trčanja. Ponavljanje ne dokazuje utjecaj prehrane.

## Provjera i povrat

Završni build prošao je provjeru tipova bez upozorenja i pogrešaka, svih 365 Chromium scenarija u pet izoliranih skupina te 26 ciljanih Firefox scenarija. Svih 325 backend testova prošlo je na isporučenom Python kodu prije posljednje izmjene koja se odnosila na razmak u tekstu i pregledničku provjeru. Na prethodnom buildu jedan je scenarij skrolanja na 390 px prekoračio 60 sekundi. Na završnom je prošao za 52,2 s uz isti rok. Provjerene su širine 320, 360, 390, 430, 768, 1366 i 1920 px. Fizički uređaji ostaju otvorena provjera.

Nakon privremenog kašnjenja pri pripremi, ponovno su provjerene obje adrese prethodnog izdanja. Prvi poziv skripte za ponovno pokretanje zaustavljen je prije zaustavljanja servisa zbog nedostupne naredbe Get-FileHash. Poslije ponovne provjere svih datoteka skripta je uspješno pokrenuta iz PowerShella 7. Na lokalnoj i Tailscale adresi provjereno je po 159 datoteka i zdravlje poslužitelja. Pregledničke provjere na obje adrese obuhvatile su automatsko i ručna razdoblja, stari ugovor, prikaz Runna i Garmin podataka, dnevnik, pokrivenost i povijest od 28 i 90 dana. Nije bilo HTTP pogrešaka ni pogrešaka konzole.

Kopija i aktivna baza prošle su SQLite provjere integriteta i stranih ključeva. Neposredno nakon aktivacije svih 49 tablica bilo je identično kopiji. Nakon otvaranja aplikacije 44 su ostale identične. U ostalih pet sačuvani su svi ključevi i vrijednosti, uz promjene isključivo vremena dohvata, pokušaja i posljednjeg viđenja. Nema promjene sheme ili probnih upisa u produkcijski dnevnik.

Za povrat aktivnog izdanja u produkcijskom direktoriju u PowerShellu 7 pokreni `& .\backups\GPS-20261212-training-nutrition-02\restart.ps1 -Rollback`. Skripta provjerava vlasnika procesa i verziju sučelja, zaustavlja zakazani poslužitelj, vraća četiri Python modula i prethodni ulazni HTML te pokreće isti zadatak. Provjeri obje adrese s `py -3.14 backups/GPS-20261212-training-nutrition-02/active.py` ili provjerom prethodnog manifesta. Za trajni povrat izvornog koda uskladi Git obrnutim commitom nakon pregleda lokalnih izmjena. Prethodni resursi ostaju dostupni otvorenim karticama. Kopije su u `backups/GPS-20261212-training-nutrition-02` kao `before.zip`, `after.zip`, `source` i `before.sqlite3`. Kod povrata aplikacije zadrži aktivnu bazu i naknadne unose.

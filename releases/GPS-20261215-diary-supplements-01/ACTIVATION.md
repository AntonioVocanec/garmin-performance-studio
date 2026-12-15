# GPS-20261215-diary-supplements-01

Izvor aplikacije `b3d61d54cd7dc3711ef069a3fa7e4c6f1700234a`. Prethodno izdanje `GPS-20261215-meal-preview-02` na `1207db4a3cbca2883f0633f2b9eefe1c6a72b3ad`. Identitet aktivnog sučelja potvrđuju kontrolni zbrojevi u manifestu. Nema migracije baze.

## Dnevnik i dodaci

- Uključivanje prekidača „Dnevnik je potpun” potvrđuje raspoređene doze prikazane za taj dan u jednoj transakciji s dnevnikom. Napomena uz prekidač najavljuje broj doza. Za neuzetu dozu prvo odaberi „Preskoči”. Doze ulaze u dnevne zbrojeve prema spremljenoj deklaraciji i umanjuju praćenu zalihu koliko je dostupno.
- Već uzete i preskočene doze ostaju sačuvane. Poništenu dozu, slučaj ručnog unosa iste bočice u istom obroku i isključeni obrok treba provjeriti ručno. Otključavanje ne poništava doze. Ranije zaključeni dani ostaju nepromijenjeni. Kartice otvorene prije isporuke traže jednokratno ponovno učitavanje za automatsku potvrdu.
- Ako se raspored u međuvremenu promijeni, aplikacija osvježava dnevnik i traži novi pregled. Provjeravaju se datum, termin, obrok, bočica, deklaracija i količina.
- Revizija je potvrdila šest propusta. Zastarjela korekcija stanja i potvrda pogrešne doze sada se odbijaju. Ručno prebrojano stanje ostaje mjerodavno nakon poništavanja ranije doze. Ponovljeno stvaranje namirnice ili kopiranje recepta s istim ključem vraća spremljeni rezultat. Uređivanje količine nepokrivene gotove porcije čuva i preračunava manjak.

## Provjere

- U izoliranom QA prošlo je 682 Python testova. Provjera tipova i produkcijski build uspješni. Chromium je obuhvatio 255 postojećih provjera Prehrane, šest ponovljenih scenarija iz revizije i pet novih testova. Skupine dijelom ispituju ista ponašanja. Firefox je prošao 32 ciljanih testova. Provjere uključuju zaslon širine 320 px, istodobne zahtjeve, zastarjeli obrazac, opoziv, ponovno zaključivanje, zalihu i zbroj magnezija. Kontrola 11 baza revizije prošla je bez odstupanja. Nakon prekida lokalne veze ponovljen je test galerije u Chromiumu, a nakon isteka vremena mobilnog kalendara ponovljen je cijeli Firefox skup od 14 testova. Fizički uređaji ostaju OPEN.
- Produkcija je provjerena lokalno i preko Tailscalea. Na svakoj adresi potvrđeni su health, 168 datoteka, 41 dodatnih resursa prethodne verzije i 148 putanja. Pregled u obje verzije otvorene kartice prošao je bez upisa u dnevnik. Novi prikaz provjeren je za dva dana s planiranim i uzetim dozama. Ranije otvorena kartica zadržala je upit i učitala odgođeni modul.
- Kopija i aktivna baza prošle su provjere integriteta i stranih ključeva. Provjereno je 52 tablica, od kojih je 52 nepromijenjeno. Nema izgubljenih ključeva. Prehrana i dodaci ostali su nepromijenjeni.

## Povrat

Kopija baze, izvor i resursi nalaze se u `backups/GPS-20261215-diary-supplements-01/`. Za izravan povrat iz ovog izdanja u produkcijskoj kopiji pokreni `py -3.14 -B backups/GPS-20261215-diary-supplements-01/deliver.py rollback`. Skripta vraća prethodnu ulaznu stranicu i Python module, ponovno pokreće servis te provjerava prethodne resurse. Git se usklađuje zasebnim povratnim commitom. Baza ostaje aktualna kako bi se sačuvali novi unosi.

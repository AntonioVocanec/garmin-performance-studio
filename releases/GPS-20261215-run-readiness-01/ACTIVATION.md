# GPS-20261215-run-readiness-01

## Analiza trčanja

Spremljene dionice i opterećenje prije starta dostupni su tijekom čekanja na sat. Ako privremeno nedostaje plan, koristi se samo prethodno potvrđen raspored s podudarnim identitetom, kontrolnim zbrojem, dionicama i vremenima. Arhivski prikaz ima oznaku izvora.

Pregled spremnosti razlikuje ranije datume za osobnu usporedbu i parove ranijih trčanja za provjeru unosa. Uz odstupanje prikazana su podudarna i suprotna opažanja. Broj usporedbi i razlike nisu dokaz uzroka.

Arhiva sada podržava temperaturu i vlagu iz potpunih procjena za trening. Popunjavanje prethodnih 90 dana uz postojeću privolu daje prednost posljednjem treningu i sličnim trčanjima. Postavka korisnika ostala je nepromijenjena.

Jedinstvena vodeća tema iz barem dvije ranije pozitivne ocjene određuje redoslijed detalja. Prilagodba se može isključiti. Izračuni ostaju jednaki.

## Provjera i aktivacija

U prvom krugu tri od pet simuliranih korisnika podržala su objavu. Poboljšani su oznaka dopuštenog odstupanja, objašnjenje različitih veličina uzorka, povratna informacija o personalizaciji, brojanje dionica i prikaz na uskom zaslonu. Nakon toga svih pet podržalo je objavu u tri provjere, uključujući završni paket. Prag je bio četiri glasa. Simulacije nisu istraživanje sa stvarnim ispitanicima.

Izvorni commit `ad807f0667ba6a6bae6fbcf3c6ebd1eac33ac284`. Prošlo je 699 Python testova, provjera Sveltea i izgradnja. Prošle su 303 ciljane provjere u tri preglednika te naknadnih 63, 42 i 42 provjere nakon pojedinih dorada. Prošlo je svih 18 produkcijskih scenarija čitanja, od toga 2 pri ponovljenoj provjeri. U prvom prolazu dvije su provjere prekoračile vrijeme čekanja tijekom privremenog ograničenja dohvata s Garmina. Nakon isteka ograničenja obje su prošle bez izmjena. Odvojeno je za dva intervalna treninga simuliran prekid dohvata plana. U oba slučaja ciljevi iz arhive odgovarali su izvornom planu. Fizički uređaji i cjelokupan Playwright paket nisu provjereni.

Uz aktivaciju je ponovno pokrenut lokalni poslužitelj. Provjereni su lokalni i Tailscale pristup te stare i nove datoteke. Shema baze je nepromijenjena, provjere integriteta i vanjskih ključeva su uredne.

## Povrat

Nakon provjere aktivne verzije i lokalnih promjena pokreni `py -3.14 backups/GPS-20261215-run-readiness-01/deliver.py rollback` iz korijena projekta. Skripta vraća prethodnu ulaznu stranicu i izmijenjene module poslužitelja, ponovno pokreće poslužitelj i provjerava datoteke. Povrat izvora u Gitu zahtijeva zaseban pregled i commit.

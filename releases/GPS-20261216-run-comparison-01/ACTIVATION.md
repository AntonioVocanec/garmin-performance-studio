# GPS-20261216-run-comparison-01

## Analiza trčanja

Izravna usporedba uzastopnih dana odvojena je od uobičajenog rezultata na sličnim trčanjima. Za kilometre istog rednog broja provjeravamo tempo, pokrivenost pulsa i stajanje. Ruta može biti različita. Povratak iz dnevnika ponovno odabire polazno trčanje.

Prikaz tri prethodna dana povezuje potpunost dnevnika, unos, dnevno opterećenje i opcionalnu provjeru potrošnje. Odvojeno se provjerava unos dva i tri dana prije trčanja, uz sličan unos dan prije i bez preklapanja dnevnika. Usporedbe razlikuju nedovoljan uzorak, mješovite nalaze, mogući i ponavljajući obrazac. Uži uzorak uključuje sličan san.

Intervali prikazuju tempo, puls, prvo trajno usporavanje, početak, završnicu i promjenu pulsa u usporedivim odmorima. Nepotpuna mjerenja i različiti zadaci ograničavaju zaključke.

Osobne usporedbe vremenskih uvjeta uključuju temperaturu, vlagu i čeoni vjetar. Postavka dohvata povijesnih uvjeta ostaje nepromijenjena. Odabir najsličnijih parova može dati manje parova od teoretskog maksimuma. Podaci opisuju povezanost i ne mogu dokazati uzrok.

Provjera pouzdanosti ponavlja usporedbu izostavljanjem pojedinih datuma. Dodatne zaštite prepoznaju sumnjive zapise sna, nedostatnu pokrivenost i nevjerodostojne vrijednosti pulsa.

## Provjera i aktivacija

Izvorni commit `2dbb25a6c8ec27f96b6d26c51f0578a5c9744222`. Prošlo je 716 testova u Pythonu, provjera Sveltea bez upozorenja, produkcijska izgradnja i 225 ciljanih scenarija u Chromiumu, Firefoxu i WebKitu. U prvom prolazu završnog paketa prošla su 224 scenarija. Nakon prekoračenja čekanja u WebKitu ponovno je pokrenuto svih osam provjera praćenja dionica i sve su prošle. Prvi prolaz na produkciji otkrio je previsok sažetak na uskom zaslonu te izostanak opisne usporedbe pulsa kod različitih oporavaka. Tijekom testa bio je ograničen i dohvat s Garmina. Završna dorada skratila je sažetak i vratila medijane uz oznaku ograničenja kada je pokrivenost pulsa dovoljna. Prošlo je još 18 provjera u tri preglednika te ponovna provjera obaju slučajeva i usporedbe uzastopnih dana na stvarnim treninzima. U naknadnoj provjeri tipkovnice jednom je isteklo čekanje na gumb za usporedbu energije. Isti scenarij zatim je prošao tri puta zaredom bez izmjena. Prošlo je 19 produkcijskih scenarija čitanja, od toga 2 pri ponovljenoj provjeri. Fizički uređaji i cjelokupan Playwright paket nisu provjereni.

Dva UI/UX pregleda i osam simuliranih QA provjera. Nakon ispravaka svih osam podržalo je objavu. Provjere uključuju sintetičke rubne slučajeve i rad u pregledniku. Lokalne snimke i osobni podaci izostavljeni su iz Gita.

Poslužitelj ponovno pokrenut. Lokalni i Tailscale pristup provjereni. Integritet baze i vanjski ključevi provjereni, shema nepromijenjena.

## Povrat

Nakon provjere aktivne verzije i lokalnih promjena pokreni `py -3.14 backups/GPS-20261216-run-comparison-01/deliver.py rollback` iz korijena projekta. Skripta vraća prethodnu ulaznu stranicu i prethodno postojeće promijenjene module, ponovno pokreće poslužitelj i provjerava datoteke. Povrat izvora u Gitu zahtijeva zaseban pregled i commit.

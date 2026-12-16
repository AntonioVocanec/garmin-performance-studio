# GPS-20261216-run-follow-03

## Analiza trčanja

- Usporedba intervala odvojeno prikazuje isti plan i početna ponavljanja iz drugih planova s podudarnim zadatkom, tempom i oporavkom. Medijan traži tri ranija datuma.
- Automatska provjera jednog osobnog pitanja uključuje se na zahtjev. Poslužitelj koristi postojeću lokalnu arhivu i odvojenu privatnu datoteku postavki. Pregled ranijih treninga ostaje ograničen na tada dostupne datume.
- Dnevni zaključak i usporedba trčanja dijele pravilo za početak razlike pulsa. Najmanje tri uzastopna usporediva kilometra moraju imati razliku od najmanje četiri otkucaja u istom smjeru. Polovice se procjenjuju zasebno.
- Osobni vremenski profil uključuje usporedbu temperature pri sličnom vjetru i vjetra pri sličnoj temperaturi. Rezultati opisuju povezanost i ne utvrđuju uzrok.
- Sedam prethodnih dana objedinjuje trčanje, aktivnosti, prehranu, san, noćni HRV i puls u mirovanju. Nula se razlikuje od nepoznate vrijednosti.

## Provjera i aktivacija

Izvorni commit `1d4acd571930152fa0e4bdb9b2b47708b3a33728`. Prošlo je 832 testova u Pythonu. Svelte provjera završila je bez grešaka i upozorenja. Vite upozorava na veličinu paketa. Svih 288 ciljanih scenarija za analizu trčanja prošlo je u Chromiumu, WebKitu i Firefoxu kroz ponovljene provjere. Ispravljena je provjera ponovnog otvaranja nakon sukoba postavki. Nakon razdvajanja oznaka za ocjene i automatsku provjeru otkriveno je da WebKit pri pritisku na poveznicu poslije promjene širine može pomaknuti sadržaj prije otpuštanja tipke. Promjena fokusa nije to riješila pa je vraćeno izvorno ponašanje. Test sada čeka dovršetak promjene širine i provjerava vidljivost poveznice. Prošlo je svih 15 ponavljanja u WebKitu i sve 63 ciljane provjere. Klik usred same promjene širine ostaje ograničenje. Cijeli paket Playwright i fizički uređaji nisu testirani.

Na aktivnoj verziji prošla su sva 24 scenarija, od toga 22 u prvom prolazu. Prije ponavljanja provjera intervala i opterećenja primijećeno je ograničenje vanjskog dohvata. Točan uzrok isteka nije potvrđen. Provjerene su datoteke i API rute na obje aktivne adrese, integritet baze i strani ključevi. Shema baze nije promijenjena.

## Povrat

Nakon provjere aktivne verzije i lokalnih promjena pokreni `py -3.14 backups/GPS-20261216-run-follow-03/deliver.py rollback` iz korijena projekta. Skripta vraća prethodnu ulaznu stranicu i prethodno postojeće promijenjene module, ponovno pokreće poslužitelj i provjerava datoteke. Povrat izvora u Gitu zahtijeva zaseban pregled i commit.

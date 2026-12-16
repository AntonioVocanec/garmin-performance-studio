# GPS-20261216-run-depth-01

## Analiza trčanja

- Osnovna usporedba koristi barem tri ranija datuma iste namjene i sličnog tempa. Prilagođena dodatno provjerava duljinu, trajanje i dostupne uvjete. Za provjerenu procjenu trebaju najmanje pet usporedivih datuma i tri ranije provjere. Sumnjiva mjerenja i nepouzdan raspon nisu osnova za provjerenu procjenu.
- Usporedba trčanja A i B prikazuje prosjek cijelih treninga te medijane razlika na kilometrima sličnog tempa uz postupno ograničavanje razlike snage, uspona i vjetra. Ovi medijani ne pokazuju koliko je otkucaja uzrokovao pojedini čimbenik.
- Unos pojedinog prethodnog dana prikazan je odvojeno od ukupnog unosa u razdoblju. Za procjenu slijeda prehrane, odmora i treninga vrijede odvojene provjere potpunosti. Dvostruke vrijednosti dnevne potrošnje ne koriste se za izračun bilance.
- Intervali imaju usporedbu radnih ponavljanja i oporavka nakon 30 ili 60 sekundi. Za osobni medijan trebaju tri usporediva ranija datuma.
- Prikaz Sažeto ili Detaljno pamti se lokalno u pregledniku. Vjetar se prikazuje brzinom i smjerom u prsa ili u leđa. Nula se razlikuje od nepoznate vrijednosti.

## Provjera i aktivacija

Izvorni commit `2b026dfdfecf976582ccf2bef229deb2cce0019a`. Prošlo je 814 testova u Pythonu i 273 ciljane provjere u Chromiumu, WebKitu i Firefoxu. Nakon prilagodbe širine tablice na uskim zaslonima ponovno je prošlo 15 provjera usporedbe trčanja. Svelte provjera završila je bez grešaka i upozorenja. Vite upozorava na veličinu paketa. Cijeli paket Playwright i fizički uređaji nisu testirani.

Na aktivnoj verziji prošla su sva 24 scenarija, od toga 22 u prvom prolazu. Ponovljene su provjere intervalne usporedbe i dostupnosti povijesnih parova. Zabilježeno je privremeno ograničenje Garminova dohvata, a uzrok pojedinog čekanja nije potvrđen. Provjerene su datoteke i API rute na obje aktivne adrese, integritet baze i strani ključevi. Shema baze nije promijenjena.

## Povrat

Nakon provjere aktivne verzije i lokalnih promjena pokreni `py -3.14 backups/GPS-20261216-run-depth-01/deliver.py rollback` iz korijena projekta. Skripta vraća prethodnu ulaznu stranicu i prethodno postojeće promijenjene module, ponovno pokreće poslužitelj i provjerava datoteke. Povrat izvora u Gitu zahtijeva zaseban pregled i commit.

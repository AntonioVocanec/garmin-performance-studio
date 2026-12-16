# GPS-20261216-run-story-01

## Analiza trčanja

Zaključak za usporedive uzastopne dane nastaje iz provjerenih razlika pulsa, usporedivih kilometara, stabilnih osobnih usporedbi, vremena i potvrđenih dnevnika. Procjena potrošnje ne ulazi u zaključak ako je privremena ili zastarjela. Izvedba i unos ne dokazuju uzrok. Prikaz ne procjenjuje zalihe glikogena.

- Za masu uz trčanje koristi se vaganje istog dana prije starta s poznatim vremenom. Usporedba unosa na dan dnevnika zasebno opisuje svoj približan izračun.
- Razmak od dužine i opterećenje pokrivaju do 96 sati po stvarnom vremenu starta. Za povijesni medijan potrebna su tri usporediva datuma. Označena dužina na traci ulazi u prethodno opterećenje i razmak.
- Usporedba dva odabrana trčanja ima osam pokazatelja, označene usporedive kilometre, tipkovničku navigaciju i obrazloženja izostavljanja.
- Upozorenja za nesklad prosjeka, skokove pulsa, sličnost s kadencom i nedostatna mjerenja ograničavaju zaključke. Provjera ne jamči točnost uređaja.
- Neovisni parovi prvo se optimiraju po broju, zatim po ukupnom odstupanju. Ako se unutar računske granice ne dokaže optimalan odabir, usporedba se označava kao nepotvrđena.

## Provjera i aktivacija

Izvorni commit `79d7dbcc7eee64a58955b091e87406807daf7513`. Prošlo je 744 testova u Pythonu. Svelte je prošao bez grešaka i upozorenja. U prvom krugu preglednika 231 od 234 provjere prošle su tijekom dorade dohvaćanja mase i datuma usporedbe. Nakon dorade prošle su sve 234 ciljane provjere u Chromiumu, WebKitu i Firefoxu. Nakon prilagodbe tablice na uskim zaslonima i provjere zastarjelosti u starijem prikazu ponovno su prošle 54 provjere.

Na produkciji je prošlo 20 scenarija s pristupom samo za čitanje. U prvom prolazu isteklo je čekanje u tri scenarija. Provjera spremljenog pitanja, povratak s dana odmora i otvaranje oporavka zatim su prošli po tri puta zaredom bez promjene koda. Uzrok povremenog kašnjenja nije potvrđen. Provjereni su sadržaji datoteka preko obje aktivne adrese, rute i integritet baze. Nije bilo migracije. Cijeli paket Playwright i fizički uređaji nisu testirani.

## Povrat

Nakon provjere aktivne verzije i lokalnih promjena pokreni `py -3.14 backups/GPS-20261216-run-story-01/deliver.py rollback` iz korijena projekta. Skripta vraća prethodnu ulaznu stranicu i prethodno postojeće promijenjene module, ponovno pokreće poslužitelj i provjerava datoteke. Povrat izvora u Gitu zahtijeva zaseban pregled i commit.

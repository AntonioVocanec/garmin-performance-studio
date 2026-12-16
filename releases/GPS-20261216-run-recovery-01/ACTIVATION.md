# GPS-20261216-run-recovery-01

## Pokrivenost oporavka između ponavljanja

Za odmor od barem 60 sekundi brojač uključuje valjano mjerenje nakon 30 sekundi i kad nema mjerenja na 60. sekundi. Svaki odmor broji se jednom. U usporedbama se i dalje odvojeno obrađuju mjerenja na 30 i 60 sekundi. Prekidi ostaju isključeni.

## Aktivacija

Izvorni commit `caae114711cdc5b545d55ac4bbaf0d9dbec50d2c`. Prošlo je 375 ciljanih testova u Pythonu. Provjeren je brojač na aktivnoj arhivi i prikaz intervala u pregledniku. Dvije od tri provjere u pregledniku prošle su odmah. Potpunost podataka o aktivnostima privremeno je pala nakon djelomičnog dohvata. Nakon punog osvježavanja potvrđena je pokrivenost i prošla je preostala provjera. Ograničenje kod budućih djelomičnih dohvata ostaje. Sadržaj web aplikacije i shema baze ostali su isti. Integritet baze, datoteke i API rute provjereni su na aktivnoj verziji.

## Povrat

Nakon provjere aktivne verzije i lokalnih promjena pokreni `py -3.14 backups/GPS-20261216-run-recovery-01/deliver.py rollback` iz korijena projekta. Skripta vraća prethodnu ulaznu stranicu i prethodno postojeće promijenjene module, ponovno pokreće poslužitelj i provjerava datoteke. Povrat izvora u Gitu zahtijeva zaseban pregled i commit.

# GPS-20261216-run-field-01

## Analiza trčanja

- Usporedba pulsa na kilometrima sličnog tempa ima i stroži izračun. Traži snagu unutar 5 % prosjeka para, uspon unutar 3 m i čeoni vjetar unutar 3 km/h. Za prikaz medijana trebaju barem tri para. Uz rezultat su prikazane razlike u koraku i usporedba polovica trčanja.
- U odjeljku „Ponavlja li se ovo kod mene?” moguće je odabrati jedno od sedam pitanja i usporediti ranija trčanja u 90, 180 ili 365 dana. Samo na zahtjev se u pregledniku pamte pitanje i razdoblje. Odabrano trčanje ne ulazi u parove. Rezultati opisuju povezanost i ne utvrđuju uzrok.
- Pregled dostupnosti razlikuje nepotpuna mjerenja, sumnju na senzor i nepoznate vrijednosti. Provjera vaganja ostaje dobrovoljna. Za dopunu vremena iz povijesti bira se jedno trčanje.
- Popis za izbor drugog trčanja učitava se na zahtjev bez izračuna prognoze. Pri pristizanju mjerenja ostaje otvoren odabrani prikaz. Za nedostupne vremenske podatke može se ponoviti dohvat.
- Usporedba GPS tragova pokreće se otvaranjem odjeljka „Isti dijelovi rute”. Za podudaranje trebaju najmanje 1 km u istom smjeru i dovoljno zajedničkih točaka. Bliske paralelne staze mogu se zamijeniti. Usporedba po rednom kilometru prikazana je odvojeno. Nova provjera vjetra za dionice pokreće se na zahtjev.

## Provjera i aktivacija

Izvorni commit `97f82e980def7880404da953882ce3b34015f6d4`. Prošlo je 768 testova u Pythonu. Svelte provjera završila je bez grešaka i upozorenja. Vite je upozorio na veličinu dijela paketa. Pri prvoj ciljanoj provjeri u preglednicima isteklo je čekanje u jednom od 255 slučajeva. Nakon izmjena prošlo je svih 255 ciljanih provjera u Chromiumu, WebKitu i Firefoxu. Nakon dopune pregleda vaganja ponovno je prošlo 27 provjera. Cijeli paket Playwright i fizički uređaji nisu testirani.

Na aktivnoj verziji prošao je 21 scenarij. U prvom prolazu prošlo ih je 18. Zabilježeno je privremeno ograničenje Garminova dohvata. Ponovno su nakon prestanka ograničenja prošli dohvat intervalnog plana, provjera učitavanja tragova i povratak na posljednje trčanje. Ne može se za svaki pojedini slučaj potvrditi isti uzrok. Provjerene su datoteke i API rute na obje aktivne adrese, integritet baze i strani ključevi. Shema baze nije promijenjena.

## Povrat

Nakon provjere aktivne verzije i lokalnih promjena pokreni `py -3.14 backups/GPS-20261216-run-field-01/deliver.py rollback` iz korijena projekta. Skripta vraća prethodnu ulaznu stranicu i prethodno postojeće promijenjene module, ponovno pokreće poslužitelj i provjerava datoteke. Povrat izvora u Gitu zahtijeva zaseban pregled i commit.

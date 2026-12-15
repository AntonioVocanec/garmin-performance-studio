# GPS-20261215-run-evidence-01

## Analiza trčanja

Zaključak ističe odnosi li se usporedba na današnje ili ranije trčanje. Traka prikazuje broj prikupljenih parova do najmanje tri. Za svaki par prikazani su manji i veći unos uz datum trčanja i ishod. Pregled izostavljenih zapisa objašnjava pravila odabira i vodi do odgovarajućeg dnevnika.

Za procjenu ponavljanja obrasca dva uzastopna razdoblja od 90 dana obrađuju se zasebno. U svakom su potrebna barem tri para. Za dosljedan smjer treba se podudarati barem dvije trećine razlika u svakom razdoblju. Ova opisna provjera ne potvrđuje uzročnost. Ukupan odabir za 180 dana ostaje zaseban.

Ocjene korisnosti mogu se izmijeniti i ukloniti. Ostaju u pregledniku. Za ručnu provjeru s trkačima dostupna su četiri samostalna primjera bez pristupa arhivi ili slanja odgovora.

## Provjera i aktivacija

U prvoj provjeri deset simuliranih korisnika s različitim iskustvom odobrilo je verziju uz primjedbe o tumačenju parova i smjeru razlike. Nakon dorade svih deset ponovno je glasalo za. Prag je bio osam glasova. Simulacije nisu istraživanje sa stvarnim ispitanicima. Izravna povratna informacija korisnika primijenjena je u naslovnoj usporedbi pulsa.

Izvorni commit `5d4ca6f3a591909de0738df14cb761958610760b`. Prošlo je 693 Python testova, provjera Sveltea i izgradnja. U prvom pokretanju prošlo je 295 od 297 ciljanih provjera. U dva preglednika nedostajali su datumi u testnim podacima novog scenarija. Nakon dopune prošao je taj scenarij u sva tri preglednika te svih 36 provjera zahvaćene datoteke. Prošlo je svih 18 produkcijskih scenarija čitanja, od toga 2 pri ponavljanju. Provjera intervala i opterećenja prethodna 72 sata zatražila je ponavljanje. Fizički uređaji i cjelokupan Playwright paket nisu provjereni.

Uz aktivaciju je ponovno pokrenut lokalni poslužitelj. Provjereni su lokalni i Tailscale pristup te stare i nove datoteke. Shema baze je nepromijenjena, provjere integriteta i vanjskih ključeva su uredne.

## Povrat

Nakon provjere aktivne verzije i lokalnih promjena pokreni `py -3.14 backups/GPS-20261215-run-evidence-01/deliver.py rollback` iz korijena projekta. Skripta vraća prethodnu ulaznu stranicu i modul izračuna, ponovno pokreće poslužitelj i provjerava datoteke. Povrat izvora u Gitu zahtijeva zaseban pregled i commit.

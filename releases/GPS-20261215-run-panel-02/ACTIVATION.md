# GPS-20261215-run-panel-02

## Analiza trčanja i Moja izvedba

Zaključak odvaja tijek odabranog trčanja od usporedbe s ranijim treninzima. Uz unos ugljikohidrata prikazuje koliko je dostupno parova za usporedbu. Za radne dionice može se odabrati ponavljanje i pogledati razlika u sekundama za prijeđenu udaljenost. U Mojoj izvedbi plan i raniji rezultati prikazani su odvojeno.

## Simulacija uporabe

Deset pomoćnika odigralo je uloge korisnika s različitim iskustvom na širinama od 320 do 1440 px. Provjeravali su tumačenje pulsa i prehrane, odstupanja na intervalima, planirano usporavanje i prepoznavanje zadatka iz plana. Prag je bio 8 od 10. U prvom krugu nitko nije glasao za spremnost. U drugom je svih deset glasalo za, uz četiri primjedbe na redoslijed datuma. Nakon dorade datum je u sažetku prikazan hrvatskim redoslijedom. U trećem krugu svih deset ponovno je glasalo za. Poslije otkrivanja izostavljenog naslova u detaljima izmjeničnih intervala uveden je dodatni zadatak. U četvrtom krugu svih deset pomoćnika provjerilo je popravljeni prikaz i glasalo za. Simulacije nisu istraživanje sa stvarnim ispitanicima.

## Provjera i aktivacija

Izvorni commit `d77cf8c6baec756c3b1bd70ae5603f34a3911a19`. Prošlo je 690 Python testova, provjera Sveltea i izgradnja. Prije zadnje dorade datuma prošlo je 288 ciljanih provjera u Chromiumu, WebKitu i Firefoxu. Nakon dorade prošla je još 51 provjera u tim preglednicima. Završna verzija pojašnjava zašto su radne dionice na satu označene neparnim brojevima i prikazuje zaseban rezultat odabrane skupine. Nakon te dorade prošlo je 138 ciljanih provjera. Za završno glasanje korištena je ista izgradnja kao za aktivaciju. Produkcijske provjere čitanja prošle su za 17 scenarija, od toga 1 pri ponavljanju. Provjera podjele dužine uspješno je ponovljena uz izričito čekanje potpunog odgovora za zatraženi korak. Fizički uređaji i cjelokupan Playwright paket nisu provjereni.

Poslužitelj nastavlja rad bez restarta. Provjereni su lokalni i Tailscale pristup te stare i nove datoteke. Shema baze je nepromijenjena, provjere integriteta i vanjskih ključeva su uredne.

## Povrat

Nakon provjere aktivne verzije i lokalnih promjena pokreni `py -3.14 backups/GPS-20261215-run-panel-02/deliver.py rollback` iz korijena projekta. Skripta vraća prethodnu ulaznu stranicu i provjerava datoteke. Povrat izvora u Gitu zahtijeva zaseban pregled i commit.

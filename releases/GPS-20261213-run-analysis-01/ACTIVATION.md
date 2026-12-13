# GPS-20261213-run-analysis-01

**Analiza trčanja** aktivirana je 13. prosinca 2026. iz commita `d443785`. Prethodno izdanje bilo je `GPS-20261213-unified-catalog-01`.

## Četiri faze

1. Sažetak razlikuje uobičajen unos od usporedbe s dnevnicima prije sličnih trčanja. Nova provjera navodi uključene datume i razloge izostavljanja. Odabrano trčanje i isti datum isključeni su iz povijesnih parova.
2. Prikaz je odvojio tempo s aktivnim satom od tempa u kretanju, kraću završnicu od punih kilometara i regionalni vjetar od procjene na trasi. Promjena osnovnog razdoblja čuva otvorene dionice i istraživanje.
3. Provjera obuhvaća jedan ili dva ranija dana, sve obroke ili pojedinu vrstu obroka i filtre za energiju, san i prethodno opterećenje. Nepotpuni dnevnici i procjene imaju posebne razloge isključenja.
4. Usporedba polovica trčanja i sličnosti uvjeta uključuje tempo, puls, vjetar, temperaturu i profil po četvrtinama. Uvjeti ranijih aktivnosti dohvaćaju se na zahtjev. Korisnik može spremiti jednu pretpostavku u svoj preglednik. Pravila i ograničenja objašnjeni su u `RUN_CONDITIONS.md`.

## Provjera

Prošlo je svih 410 Python testova, 55 ciljanih scenarija u Chromiumu i po 27 u Firefoxu i WebKitu. Svelte i TypeScript prošli su bez pogrešaka i upozorenja. Vite i dalje upozorava na veličinu paketa ECharts. Objavljen je provjereni skup datoteka iz izdvojene izgradnje.

U aktivnoj aplikaciji Chromium je provjerio sažetak, oba pokazatelja, dionice i polovice, promjenu 7 → 84 → 28, razdoblja istraživanja i povijesti, filtre, lokalnu pohranu provjere, ponovno učitavanje i poveznicu na prethodni dnevnik. Provjerene su širine 320, 390, 768, 862 i 1366 px. Fizički uređaji nisu testirani. Zahtjevi za pisanje bili su blokirani.

Na lokalnoj i Tailscale adresi provjereno je po 161 datoteka i po 40 dodatnih resursa prethodne verzije. Svih 126 postojećih API putanja je očuvano. Dodan je `GET /api/analytics/run-evidence`. Poslužitelj je ponovno pokrenut. Shema baze je nepromijenjena, a provjere integriteta i stranih ključeva prošle su prije i nakon aktivacije.

## Povrat na prethodno izdanje

Provjeri da je ovo izdanje aktivno i pregledaj lokalne izmjene. Iz korijena projekta pokreni `py -3.14 backups/GPS-20261213-run-analysis-01/deliver.py rollback`. Skripta vraća prethodnu ulaznu stranicu i prethodne verzije pet izmijenjenih modula poslužitelja te ponovo pokreće aplikaciju. Dodani modul ostaje izvan aktivnih ruta. Povrat izvora u Gitu zahtijeva zaseban pregled i commit.

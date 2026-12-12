# GPS-20261212-run-carbs-01

**Analiza trčanja i unos ugljikohidrata** aktivirana je 12. prosinca 2026. iz commita `372c638`. Prethodno izdanje bilo je `GPS-20261212-catalog-refresh-01`.

## Promjene

- Odabir pulsa ili tempa povezuje tumačenje, referentna trčanja i prikaz povijesti. Zajednička usporedba obuhvaća iste datume za izvedbu i unos UH. Ranija trčanja istog dana dijele dnevnik i ne povećavaju broj datuma.
- Kada nedostaju tri potpuna dnevnika prije usporedivih trčanja, sažetak može prikazati uobičajeni unos iz zasebnog razdoblja od 28 dana. Taj se podatak ne koristi za zaključak o izvedbi.
- Povijest prikazuje jednu seriju po pokazatelju. Nepotpun EU zbroj ne prikazuje se kao drugi dnevni unos uz puni dnevnik. Za postotak EU cilja treba potpun usporediv EU zbroj.
- Usporedba parova razlikuje manji i veći unos bez obzira na kronološki redoslijed. Jednako prikazane količine su neutralne. Prikaz uključuje broj prihvatljivih datuma, uvjete uparivanja i uvid u pojedinačne parove.

## Provjera

Prošlo je 390 Python testova, 48 provjera u Chromiumu te po 11 u Firefoxu i WebKitu. Svelte i TypeScript prošli su bez pogrešaka i upozorenja. U testovima sa simuliranim odgovorima isključen je service worker i smanjeno pomicanje. Provjera dugog pomicanja prošla je pri ponavljanju nakon prekoračenja vremena pod paralelnim opterećenjem.

Dvije od četiri izgradnje, prva i četvrta, dale su identične SHA-256 vrijednosti svih 165 datoteka. Objavljena je provjerena četvrta izgradnja. Vite i dalje upozorava na veličinu paketa ECharts.

Na lokalnoj i Tailscale adresi provjerene su sve datoteke te 40 dodatnih resursa prethodne verzije. Ostalo je 126 API putanja. Poslužitelj nije ponovno pokretan, a shema i izvorni kod poslužitelja ostali su nepromijenjeni.

U aktivnoj aplikaciji Chromium je samo čitanjem provjerio izravnu poveznicu, izbor oba pokazatelja, prikaz UH, učitavanje povijesti za 28 i 90 dana, oba statusa vremenskih uvjeta, ponovno učitavanje i prijelaz u Trendove. Provjerene su širine 320, 390, 768, 862 i 1366 px. Fizički uređaji nisu testirani.

## Povrat na prethodno izdanje

Provjeri da je ovo izdanje aktivno i pregledaj lokalne izmjene. Iz korijena projekta pokreni `py -3.14 backups/GPS-20261212-run-carbs-01/deliver.py rollback`. Skripta vraća prethodnu ulaznu stranicu i provjerava prethodne datoteke. Povrat izvora u Gitu zahtijeva zaseban pregled i commit.

# GPS-20261212-run-analysis-03

**Analiza trčanja** aktivirana je 12. prosinca 2026. iz commita `9acbecf`. Prethodno izdanje bilo je `GPS-20261212-declaration-01`.

U prikazu **Trening & Load** iza **Aktivnosti** nalazi se **Analiza trčanja**. Poveznica iz aktivnosti bira točan datum i trčanje. Adresa `#nutrition-training-context` preusmjerava na `#run-analysis`. Trendovi prehrane više ne pokreću analizu.

Trkač može usporediti tempo i puls uz unos ugljikohidrata prethodnog dana, san i prethodno opterećenje. Usporedba dionica uključuje vjetar na ruti, tempo, puls i uspon. [Način procjene i ograničenja podataka](../../RUN_CONDITIONS.md) opisuju prikaz dostupnosti i privatnost.

## Provjere

- Prošlo je 390 Python testova. Svelte i TypeScript prošli su bez pogrešaka i upozorenja. Dvije uzastopne izgradnje dale su jednake SHA-256 vrijednosti svih 165 datoteka. Vite i dalje prijavljuje veličinu paketa ECharts.
- U Chromiumu je prošla 121 provjera. Nakon spajanja dorade Kataloga ponovljeno je 46 ciljanih provjera. WebKit je u jednom prolazu pri odabiru druge aktivnosti ostao na detaljima. Pet ponavljanja prošlo je uspješno. Test sada smanjuje animacije i provjerava oba odredišta. Završnih devet scenarija prošlo je u svakom od tri preglednika. Pomicanje stranice provjereno je zasebno.
- Nakon restarta postojeće usluge lokalno i preko Tailscalea provjereni su zdravlje poslužitelja, svih 165 datoteka, još 37 datoteka prethodnog izdanja te popis 126 API putanja. Dodana je samo putanja za uvjete aktivnosti. Provjere integriteta i stranih ključeva prošle su prije i nakon aktivacije. Shema baze ostala je na verziji 21.
- U lokalnoj aktivnoj aplikaciji Chromium je izravno otvorio analizu uz stvarne odgovore i po jedan dohvat analize i uvjeta te se vratio u Trendove. U drugoj provjeri sa stvarnom analizom i uvjetima te simuliranim nepovezanim odgovorima provjereni su stara poveznica, dostupnost, odabir, zamjena i povratak s usporedbe dionica. Obje provjere dopuštale su samo čitanje. Provjerene su širine 320, 390, 768, 862 i 1366 px u pregledniku. Fizički uređaji nisu testirani.

## Povrat na prethodno izdanje

Prije povrata provjeri aktivno izdanje i lokalne izmjene. Dok je ovo izdanje aktivno, iz korijena projekta pokreni `py -3.14 backups/GPS-20261212-run-analysis-03/deliver.py rollback`. Skripta vraća prethodni ulazni HTML i `app.py`, ponovno pokreće postojeću uslugu te provjerava prethodne datoteke. Baza ostaje netaknuta. Povrat izvora u Gitu zahtijeva zaseban pregled i commit.

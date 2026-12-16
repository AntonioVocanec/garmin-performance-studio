# Pulse Ox Acclimation V1.2 · GPS-20261216-pulse-ox-v12-02

16. prosinca 2026. · DEPLOYED & VERIFIED · izvor `cbc84f5a51dfa708bc893057502d0c7d6564ffb5`

Prethodno aktivno izdanje `GPS-20261216-health-status-v2-02` (`1b96fcee`) uključuje `GPS-20261216-hill-score-v2-02` (`c3ea24ad`). Provjereni su završni izvještaji, slijed commitova, SHA-256 izvora obaju alata i prethodnog frontenda na obje adrese. Implementacija je izravan nastavak tog mastera, uključujući Nutrition Intelligence V6 i Pregled V1.

## Opseg i zaključci

Promjene obuhvaćaju osam datoteka u `frontend/src/pulseOx/`, dva testa i [dokumentaciju alata](../../PULSE_OX.md). [Manifest](release-manifest.json) sadrži popis i SHA-256. Nema izmjena zajedničke navigacije, stilova, ostalih alata, zaštita, API-ja, poslužitelja ni SQLite sheme. Privatni Trening & Load V2, HTML snimke i osobni zapisi nisu dio isporuke.

- U ranijem buildu dohvat istog datuma nije se ponavljao. Otvoreni vidljivi alat sada provjerava podatke svakih pet minuta. Test s pomakom popisa profila provjerava da se sačuvaju odabrani datum i sat. Simulacija ima zasebne odabire.
- U produkcijskom odgovoru stariji dio `analysis.earlier` sadrži samo noćne sate. Provjereni su broj uključenih noći prema osobnoj analizi i popis dostupnih dana prema `profiles`. Stariji zapisi ne popunjavaju dnevni prikaz. Noćni izračuni ostali su isti.
- Izvorna vodoravno pomična traka prečaca može biti šira od svog okvira i u prethodnom izdanju. Test sada mjeri promjenu širine pri otvaranju te provjerava dostupnost poveznice i širinu cijele stranice. Traka je ostala nepromijenjena.

## Provjera

[Rezultati](verification.json) sadrže pojedinačne prolaze u preglednicima i usporedbe baze. U izdvojenoj kopiji prošlo je 899 Python testova, 26 Node testova i 156 Playwright testova. Svaki od tri preglednika (Chromium, Firefox i WebKit) prošao je 17 testova Pulse Ox, 15 Hill Score i 20 Health Status. Pulse Ox provjeren je na 320, 390, 768, 1366, 1440 i 1920 px. Prošli su `pnpm check` bez dijagnostike i `pnpm build` uz postojeću obavijest o velikim paketima.

Na izoliranim podacima provjereni su lijeno učitavanje, promjena datuma i povratak, filtri i rasponi, izbor jutra i sata, praznine u SpO₂ uz dostupnu visinu, simulacija i povratak, automatsko osvježavanje te oba smjera otvaranja triju alata. U sva tri preglednika bez mreže provjeren je izvoz demonstracije i sintetičke arhive s 23, 24 i 25 sati te dva različita termina u 02:00.

Na lokalnoj i privatnoj adresi provjereno je po 189 datoteka prema buildu, 52 datoteke specifične za prethodno izdanje i nepromijenjen skup od 161 API putanje. Produkcijski Chromium prošao je po 22 koraka na 1366 i 390 px, uključujući izravno ponovno učitavanje, oba prikaza, Pregled, Hill Score, Health Status, Running Economy, Training Readiness, Analizu trčanja, Laboratorij i Nutrition Intelligence. Bez uočenih JavaScript i HTTP pogrešaka ili prelijevanja stranice. Preglednici su koristili samo čitanje. Pisanje i simulacije testirani su izolirano. Fizički telefoni nisu provjereni.

Aktivacija je zadržala svih 53 tablice bez promjene sadržaja. Nakon otvaranja aplikacije redovito osvježavanje obuhvatilo je sedam tablica povijesti i predmemorije. Svih 31 tablica prehrane ostala je identična. SQLite 21 prošao je provjere integriteta i stranih ključeva. Lokalno su očuvane sve 23 nepraćene datoteke glavne kopije. Nije bilo restarta.

## Povrat na Health Status V2 s Hill Score V2

Provjeriti da je aktivno upravo ovo izdanje i da kontrolni zbroj skripte odgovara polju `rollbackScriptSha256`. U glavnoj produkcijskoj kopiji pokrenuti

```powershell
py -3.14 -B backups/GPS-20261216-pulse-ox-v12-02/deliver.py rollback
```

U istoj lokalnoj mapi su prethodni izvor, manifest, početni HTML, oba provjerena ZIP paketa i razlika izvora. Skripta provjerava pakete i datoteke, atomarno vraća prethodni ulazni HTML i ponovno provjerava posluživanje na obje adrese. Baza ostaje netaknuta. Trajni povrat izvora traži zaseban Git revert implementacije. Povrat nije izvođen na aktivnoj aplikaciji.

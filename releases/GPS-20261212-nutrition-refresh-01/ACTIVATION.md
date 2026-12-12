# Osvježavanje u Trendovima i Stanju zaliha

Izdanje **GPS-20261212-nutrition-refresh-01** koristi aplikacijski commit `b9ef8c5fd89561d5fc19881545bccc245f5b9dbf`. Prethodno aktivno izdanje bilo je [GPS-20261212-micro-bars-01](../GPS-20261212-micro-bars-01/ACTIVATION.md).

[Manifest i SHA-256](release-manifest.json) · [Rezultati provjera](verification.json)

Uklonjena je tipka „Osvježi prehranu” iz zaglavlja Trendova i Stanja zaliha. Glavna tipka „Osvježi podatke” ostaje dostupna. Ikona osvježavanja i postavke pod Moj dan ostaju na mjestu. Logika dohvata i predmemorije ostaje ista.

## Provjere

- Provjera tipova prošla je bez pogrešaka i upozorenja. Standardni produkcijski build ponovio je svih 159 kontrolnih zbrojeva QA kandidata. Vite je upozorio na veličinu paketa.
- Na završnom commitu prošlo je po 35 testova u Chromiumu i Firefoxu. Provjereni su navigacija, osvježavanje trendova za odabrani datum glavnom tipkom, promjena cilja tjelesne mase, zalihe i dnevna kartica.
- Lokalno na 862 px i preko Tailscalea na 390 px provjereni su HTML, svih 159 datoteka po adresi, 31 resurs specifičan za prethodno izdanje i health. Na obje adrese potvrđeni su uklanjanje obje tipke, dostupnost glavne tipke, graf trendova, primitak namirnice, postavke i osvježavanje u Moj dan te kompaktne trake. U starom tabu ostala je pretraga recepata i učitali su se Trendovi. Nije bilo upisa u Prehranu ni pogrešaka u konzoli preglednika.
- Pri zatvaranju veze poslužitelj je jednom zabilježio WinError 10054 u asyncio. Nije bilo HTTP 5xx. Ponovljena provjera obiju adresa prošla je bez dodatnih prekida veze ili iznimki. Fizički uređaji ostaju OPEN.
- SQLite integritet i strani ključevi provjereni su za kopiju i aktivnu bazu. Usporedba svih 49 tablica nije pokazala razlike. Nije bilo migracije ni restarta.

## Povrat

Kopija je u `backups/GPS-20261212-nutrition-refresh-01/before.sqlite3`. Ista mapa sadrži prethodni izvor, lokalnu dopunu, manifest, frontend i patch. Provjeriti da je aktivno upravo ovo izdanje i iz korijena instalacije pokrenuti `py -3.14 backups/GPS-20261212-nutrition-refresh-01/deploy.py rollback`. Skripta vraća prethodni HTML uz sačuvane resurse i provjerava obje adrese. Povrat izvora evidentirati s `git revert b9ef8c5fd89561d5fc19881545bccc245f5b9dbf`. Zadržati aktivnu bazu i naknadne unose.

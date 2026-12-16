# Pregled V1.4 · jedna dnevna kartica

**GPS-20261216-overview-v14-01** · 16. prosinca 2026.

[Manifest](release-manifest.json) · [Provjere](verification.json) · [Korisnička revizija](../../PREGLED_V1_REVIZIJA.md)

Izvor `fabbd1da964c19b32db9779a378b05c7e3314f45`. Prethodno aktivno izdanje `GPS-20261216-run-depth-01`.

Prošla je provjera Sveltea bez pogrešaka i upozorenja. Izgradnja je uspješna uz upozorenje o veličini paketa. Prošao je 81 ciljani test u Chromiumu i po 21 u Firefoxu i WebKitu. Novi profili prikazuju otvoren dnevni sažetak. Za postojeće profile vrijedi spremljeni raspored.

Provjerene su 172 aktivne datoteke i 41 datoteka prethodnog izdanja na obje adrese. Aplikacija je zadržala 154 API rute i SQLite shemu 21. Provjere baze i vanjskih ključeva prošle su bez pogrešaka. Servis nije ponovno pokretan.

Lokalno i preko privatnog HTTPS pristupa provjereni su sažeti i prošireni prikaz na osam širina od 320 do 1920 px. Nije bilo pogrešaka JavaScripta ili API-ja ni upisa preko API-ja. Axe-core nije prijavio kršenja provjerenih pravila u sažetoj kartici. Fizički uređaji nisu provjereni.

## Povrat prethodnog prikaza

Provjeriti da je ovo zadnje aktivno izdanje i da nema novih lokalnih promjena. Iz produkcijske mape pokrenuti

```powershell
py -3.14 -B backups/GPS-20261216-overview-v14-01/deliver.py rollback
```

Skripta vraća prethodnu ulaznu stranicu i provjerava datoteke. Povrat izvornog koda uskladiti zasebnim Git commitom.

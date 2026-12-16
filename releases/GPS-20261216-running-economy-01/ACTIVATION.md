# Running Economy · Trening & Load

GPS-20261216-running-economy-01 · 16. prosinca 2026. · PRODUCTION_ACTIVE

[Manifest](release-manifest.json) · [Provjere](verification.json) · [Metodologija](../../RUNNING_ECONOMY.md)

Izvor `6c6e16801ef6b9479d6e4ae60b81ea4dc21b698f`. Prethodno aktivno izdanje `GPS-20261216-run-follow-03`. Aktivirano na izričit zahtjev korisnika za objavu, aktivaciju i slanje na Git.

Alat dijeli Garminov profil sa sažetkom u Trendovima. Otvara se na `/#running-economy` i prikazuje dane sa zapisom, prekide u povijesti, promjene procjene i zasebne referentne tablice. Datoteke s osobnim procjenama nisu uključene u izdanje.

## Provjera

Prošlo je 835 testova u Pythonu, pet provjera modela i offline datoteke te 15 ciljanih scenarija u Chromiumu, Firefoxu i WebKitu. Svelte provjera bez pogrešaka i upozorenja. Izgradnja je prošla uz upozorenje o veličini paketa. Pri ranijem izvođenju WebKit je čekao potvrdu uređivanog datuma. Test sada napušta polje i provjerava datum cijele kartice. Stariji test Pregleda koji traži uklonjeni element nije dio ciljanog paketa. Cijeli Playwright paket i fizički uređaji nisu provjereni.

Nakon ponovnog pokretanja servisa provjereno je 176 aktivnih datoteka i 41 resurs iz prethodnog izdanja na obje adrese. Svih 155 ruta ostalo je dostupno u OpenAPI specifikaciji. SQLite shema ostaje 21. Provjere integriteta i vanjskih ključeva prošle su bez pogrešaka. Produkcijski prikaz uspoređen je s odgovorom Garminova profila na lokalnoj i privatnoj HTTPS adresi u Chromiumu.

## Povrat

Provjeriti da je ovo posljednje aktivno izdanje i da nema novih lokalnih izmjena. Iz produkcijske mape pokrenuti `py -3.14 -B backups/GPS-20261216-running-economy-01/deliver.py rollback`. Skripta vraća prethodnu ulaznu stranicu i server.py te ponovno pokreće servis. Povrat izvornog koda uskladiti zasebnim Git commitom. Baza se ne vraća.

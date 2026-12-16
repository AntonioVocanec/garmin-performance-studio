# GPS-20261216-health-status-01

Health Status aktiviran je 16. prosinca 2026. u kartici Trening & Load na adresi [Health Status](http://127.0.0.1:8787/#health-status). Izvorni commit je `f9547b5a4bfcfb91084d5205d7807048c647243c`. Prethodno izdanje bilo je `GPS-20261216-running-economy-01`.

## Opseg i zaštita podataka

- Nova ruta `GET /api/health-status` čita 56 dana iz postojeće Garmin sesije. Prikaz koristi Garminova mjerenja, osobne granice i odstupanja za pojedinu noć.
- Otvoren i vidljiv prikaz provjerava zadnjih sedam noći svakih pet minuta. Stariji tjedni ostaju u predmemoriji do šest sati. Ručno osvježavanje ima zaštitni razmak od 30 sekundi.
- Privatni izvoz, podaci sesije i odgovori Garmina ostaju izvan Gita. Zadržane su postojeće lokalne prilagodbe produkcije.
- Poslužitelj je ponovno pokrenut. Shema baze ostala je na verziji 21. Provjera integriteta prošla je bez pogrešaka i bez kršenja stranih ključeva.

## Provjera

Četiri QA agenta provjerila su dohvat, osvježavanje, sučelje i regresije. Završne ciljane provjere uključile su Python, Node i Chromium te provjere u Firefoxu i WebKitu. Mobilne širine testirane su emulacijom. Vite je dovršio izgradnju uz upozorenje o veličini paketa.

Lokalno i preko privatnog HTTPS pristupa provjereno je po 179 datoteka i 44 resursa iz prethodnog izdanja. Na oba pristupa po 280 prikaza pokazatelja uspoređeno je s API-jem. Ručno osvježavanje promijenilo je vrijeme dohvata. Svih 280 zapisa pokazatelja i 56 dnevnih brojeva odstupanja podudara se s privatnim izvozom u trenutku provjere. Brojčani rezultati su u `verification.json`, a sažeci datoteka u `release-manifest.json`.

## Povratak na prethodno izdanje

Prije povratka potvrditi da je ovo posljednje aktivno izdanje i da nakon njega nije bilo drugih izmjena produkcijskih datoteka. Iz produkcijske mape pokrenuti sljedeću naredbu.

```powershell
py -3.14 -B backups/GPS-20261216-health-status-01/deliver.py rollback
```

Skripta koristi lokalnu sigurnosnu kopiju za obnovu prethodnog izdanja i ponovno pokretanje servisa. Provjeriti oba pristupa i prikaz Trening & Load. Promjene u Gitu vode se zasebno.

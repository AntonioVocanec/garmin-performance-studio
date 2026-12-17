# GPS-20261217-nutrition-calorie-averages-01

**DEPLOYED & VERIFIED** · 17. prosinca 2026. · aplikacija `bb7ad3ec78ed0506e9e6f4e757b46fe0949c8ffc` · prethodno izdanje `GPS-20261217-economy-dedup-01`.

## Izmjena

Pri zaključivanju dnevnika prikazuju se prosječna odstupanja od cilja za 7 i 28 dana. Zadržan je postojeći odgovor za 28 dana i dodan je tjedni izračun iz istih dnevnih razlika. Usporedba koristi tadašnji cilj i evidentirane kalorije. Ne uključuje planirane ili samo pripremljene obroke. Nepoznat unos i prazni zapisi u usporedbi ostaju odvojeni od izmjerene nule.

Trendovi odvajaju dnevne prosjeke od usporedbe s osobnim ciljem i ukupne razlike prema konačnoj Garminovoj potrošnji. Potvrđeni današnji unos može se usporediti s ciljem i prije kraja dana. U konačnu bilancu ulaze samo završeni, potvrđeni dani s poznatom potrošnjom. Nakon zatvaranja sažetka fokus se vraća na prekidač dnevnika.

## Provjera i aktivacija

- Typecheck bez pogrešaka i upozorenja. Produkcijski build prošao. U izolaciji ponovljeno 156/156 Python testova Prehrane, 48/48 relevantnih Chromium scenarija i po 3/3 ciljana scenarija u Firefoxu i WebKitu. Podaci za upise bili su sintetički. Četiri QA agenta ponovila su procjenu razumljivosti snimki iz perspektive početnika.
- Nakon konzistentne SQLite kopije i provjere integriteta i stranih ključeva aktiviran je izvor, ponovno pokrenut poslužitelj i zamijenjen ulazni HTML. Shema ostaje 21. U 31 tablici Prehrane nema razlika prema kopiji.
- Lokalno i preko Tailscalea potvrđeni su health, 164 rute u specifikaciji, SHA-256 svih 193 datoteka i 55 dodatnih resursa prethodnog izdanja. Chromium je na 1366 i 390 px neovisno preračunao odstupanje od cilja iz stvarnog odgovora Trendova te provjerio filtre i širinu prikaza. Za prikaz sažetka presretnut je zahtjev za zaključivanje i odgovor je simuliran u pregledniku. Bez upisa u produkciju, grešaka konzole i HTTP pogrešaka. Service worker bio je blokiran. Fizički uređaji ostaju OPEN.

## Povrat

Kopija i skripta su u `backups/GPS-20261217-nutrition-calorie-averages-01/` u glavnoj kopiji. Prije povrata provjeriti aktivno izdanje i SHA-256 skripte iz manifesta. Za odobreni povrat s ovog izdanja pokrenuti `py -3.14 -B backups/GPS-20261217-nutrition-calorie-averages-01/deliver.py rollback`. Skripta vraća prethodni HTML i modul prehrane, ponovno pokreće poslužitelj te provjerava resurse na obje adrese. Očuvati aktualnu bazu i zasebno evidentirati povrat u Gitu.

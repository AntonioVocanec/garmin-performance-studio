# GPS-20261211-supplement-scale-01

Smanjena je tipografija i gustoća mobilnog prikaza u sklopljenom odjeljku Dodaci prehrani. Na istim QA podacima kartice su na 320 px niže s 181 na 163 CSS px i na 390 px sa 165 na 149 CSS px. Na 1366 px izmjereno je 165 CSS px u oba builda.

Prošao je produkcijski build te svih 6 Chromium i 6 Firefox ciljnih scenarija. Lokalno i preko Tailscalea provjereni su veličina fonta, dva stupca i detalji s testnim podacima u pregledniku bez upisa. Na obje adrese potvrđeno je svih 108 resursa. SQLite integritet i strani ključevi prošli su, a svih 48 tablica bilo je jednako sigurnosnoj kopiji. Fizički uređaj ostaje otvoren za provjeru.

Sigurnosna kopija je u backups/GPS-20261211-supplement-scale-01. Za povrat frontenda pokrenuti spremljeni deploy.py rollback kroz Python 3.14. Povrat korisničke baze nije potreban.

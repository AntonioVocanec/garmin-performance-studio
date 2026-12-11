# GPS-20261211-supplement-scale-02

Izmjena CSS-a ograničena je na mobilni prikaz dodataka u dnevniku. Na istim QA podacima kartice su na 390 px niže sa 149 na 134 CSS px, odnosno oko 10 %. Na 320 px testni naziv stane u jedan red pa visina pada sa 163 na 134 CSS px. Na 1366 px visina ostaje 165 CSS px.

Prošli su produkcijski build te svih 6 Chromium i 6 Firefox ciljnih scenarija. Lokalno i preko Tailscalea provjereni su veličina fonta, dva stupca i detalji s testnim podacima bez upisa. Na obje adrese potvrđeno je svih 108 resursa. SQLite integritet i strani ključevi prošli su, a svih 48 tablica bilo je jednako sigurnosnoj kopiji. Fizički uređaj ostaje otvoren za provjeru.

Sigurnosna kopija je u backups/GPS-20261211-supplement-scale-02. Za povrat frontenda pokrenuti spremljeni deploy.py rollback kroz Python 3.14. Povrat korisničke baze nije potreban.

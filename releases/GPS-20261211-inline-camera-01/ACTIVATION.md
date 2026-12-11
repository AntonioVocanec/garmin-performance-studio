# GPS-20261211-inline-camera-01

Fotografiraj pokreće kameru unutar obrasca na mobilnom uređaju. Pregled snimke daje izbor Koristi fotografiju, Snimi ponovno ili Odustani. Time se zaobilazi prijelaz u vanjsku kameru koji je na prijavljenom Honoru nakon potvrde završavao početnim zaslonom aplikacije. Kamera koristi HTTPS i dopuštenje preglednika. Odabir iz galerije dostupan je i bez kamere.

Prošli su produkcijski build, typecheck s 0 pogrešaka i 2 upozorenja o vezanju DOM elemenata te 20 Chromium i 20 Firefox scenarija. Testovi koriste simulirani video za sva tri toka. Lokalno i preko Tailscalea prošla je produkcijska provjera stvarnog API-ja preglednika s virtualnom kamerom bez probnih upisa. Na obje adrese potvrđeno je svih 108 resursa, a baza je prošla provjere integriteta i stranih ključeva. Fizički Honor ostaje otvoren za provjeru.

Sigurnosna kopija je u backups/GPS-20261211-inline-camera-01. Za povrat frontenda pokrenuti spremljeni deploy.py rollback kroz Python 3.14. Povrat korisničke baze nije potreban.

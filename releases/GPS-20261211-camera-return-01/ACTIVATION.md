# GPS-20261211-camera-return-01

Kamera ima privremeni povratni unos na istoj adresi. Povratak ili otkazivanje čuvaju aktivan obrazac i korisnički unos. Desktop prikazuje odabir iz galerije. Galerija obroka vraća položaj skrola pri zatvaranju.

Završni build prošao je 19 ciljanih Chromium i 19 Firefox testova. Typecheck ima 0 pogrešaka i jedno upozorenje vezanja uvjetnog DOM elementa kamere. Simulirani Android Back prošao je u sva tri toka. Lokalni i Tailscale smoke prošli su bez upisa. Na obje adrese potvrđeno je svih 108 resursa, a baza je prošla provjere integriteta i stranih ključeva. Svih 48 tablica bilo je jednako sigurnosnoj kopiji. Fizička kamera ostaje otvorena za provjeru.

Sigurnosna kopija je u backups/GPS-20261211-camera-return-01. Za povrat frontenda pokrenuti spremljeni deploy.py rollback kroz Python 3.14. Povrat korisničke baze nije potreban.

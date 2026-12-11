# GPS-20261211-camera-confirm-01

Potvrda snimke čita sadržaj kamere prije čišćenja inputa i predaje lokalnu datoteku obrascu bez programskog povratka kroz povijest. Otkazivanje i dalje koristi postojeću zaštitu. Prvi Back nakon potvrde može potrošiti privremeni unos kamere na istoj adresi. Nečitka ili prazna snimka ima poruku uz gumbe kamere.

Prošli su build, typecheck te 20 ciljanih Chromium i 20 Firefox scenarija. Test snimke provjerava minijaturu na odabranom obroku i predoglede u AI unosu i dodacima. Lokalni i Tailscale smoke prošli su bez upisa. Na obje adrese potvrđeno je svih 108 resursa, a baza je prošla provjere integriteta i stranih ključeva. Svih 48 tablica bilo je jednako sigurnosnoj kopiji. Fizička kamera ostaje otvorena za provjeru.

Sigurnosna kopija je u backups/GPS-20261211-camera-confirm-01. Za povrat frontenda pokrenuti spremljeni deploy.py rollback kroz Python 3.14. Povrat korisničke baze nije potreban.

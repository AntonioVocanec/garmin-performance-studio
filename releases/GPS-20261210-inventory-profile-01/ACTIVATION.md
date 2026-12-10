# GPS-20261210-inventory-profile-01

Profil i ciljevi prehrane dostupni su preko zupčanika u Prehrana → Moj dan → Energija. Zalihe imaju dotjeranu akciju i dijalog za primitak namirnice. Kartica Dodaci prehrani ostaje na istom mjestu.

Završni build s novijeg produkcijskog polazišta prošao je typecheck (0 pogrešaka i 0 upozorenja), produkcijski build, 36 Chromium i 32 Firefox scenarija. Pregledničke provjere obuhvatile su širine 320, 390 i 1366 CSS px. Produkcijski pregled prošao je na lokalnoj i Tailscale adresi uz blokirane API upise i prisilnu sinkronizaciju. Fizički uređaj ostaje otvoren za provjeru.

Na obje adrese potvrđeni su health i SHA-256 za svih 106 datoteka. Prethodnih 1609 hashed resursa zadržano je na disku. SQLite v20 prošao je provjeru integriteta i stranih ključeva. Svih 48 tablica bilo je jednako sigurnosnoj kopiji. Aktivacija je zamijenila frontend bez ponovnog pokretanja poslužitelja ili migracije.

Lokalna sigurnosna kopija je pod backups/GPS-20261210-inventory-profile-01. Datoteka before.sqlite3 pohranjena je uz prethodni frontend i preflight.json. U slučaju UI regresije, iz korijena repozitorija pokreni Python 3.14 nad backups/GPS-20261210-inventory-profile-01/deploy.py rollback. Skripta provjerava aktivni hash i vraća prethodne resurse, uz zamjenu index.html na kraju. Baza ostaje na aktualnom stanju.

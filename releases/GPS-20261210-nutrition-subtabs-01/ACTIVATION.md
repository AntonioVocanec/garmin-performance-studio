# GPS-20261210-nutrition-subtabs-01

Podtabovi Zaliha i Kuhinje koriste istu cyan boju, pozadinu i donji naglasak aktivne stavke kao donja navigacija. Kontrole na mobitelu ostaju u jednom redu uz dodirne površine od najmanje 44 × 44 CSS px. Starije poveznice Meal Prep i Gotove porcije označavaju Recepti kao pripadajući podtab.

Typecheck i produkcijski build prošli su. Završne ciljane regresije obuhvatile su 37 Chromium scenarija u izdvojenoj bazi s jednim workerom i 33 Firefox scenarija. Provjereni su 320, 390 i 1366 CSS px, prebacivanje podtabova tipkovnicom, duboke poveznice i Back/Forward. Fizički uređaj ostaje otvoren za provjeru.

Lokalno i preko Tailscalea prošla su dva produkcijska scenarija uz blokirane API upise i prisilnu sinkronizaciju. Na obje adrese potvrđeni su health i 108 datoteka prema SHA-256 manifestu. Prethodni hashirani resursi sačuvani su na disku. SQLite v20 prošao je provjeru integriteta i stranih ključeva, a svih 48 tablica bilo je jednako sigurnosnoj kopiji. Aktivacija je zamijenila frontend bez ponovnog pokretanja poslužitelja ili migracije.

Konzistentna kopija baze, stari frontend i postupak povrata nalaze se u backups/GPS-20261210-nutrition-subtabs-01. Ako se pojavi regresija sučelja, iz korijena repozitorija pokrenuti Python 3.14 nad backups/GPS-20261210-nutrition-subtabs-01/deploy.py rollback. Skripta provjerava aktivni hash i vraća prethodne resurse, uz zamjenu index.html na kraju. Baza ostaje na aktualnom stanju.

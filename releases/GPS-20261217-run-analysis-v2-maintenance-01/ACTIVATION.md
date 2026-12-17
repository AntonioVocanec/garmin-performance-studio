# Analiza trčanja V2 · promjena usporednog trčanja

GPS-20261217-run-analysis-v2-maintenance-01 · DEPLOYED & VERIFIED · 2026-12-17T09:12:47+01:00

Prethodno izdanje `GPS-20261217-training-load-v3-01`, Git osnova `c375db9de97251708f4023a3ecd8e8c94bb74d85`. Implementacija `e8de17202da3679e669f49ddfa376962d5ffd32c`. SHA-256 manifesta ovog izdanja je `530ff01774d54c551437a0077d274ffce909722293f11d89728cfb7d1a8253c6`.

## Ispravak

Zakašnjeli događaj `toggle` prethodnog para mogao je ponovno otvoriti zajedničke dionice novog para. Enter bi ih tada zatvorio. `RunRouteMatch` sada prihvaća stanje samo iz još priključenog odjeljka. Promjena para poništava privolu. Za vremenski zahtjev ostaje potreban izričit odabir. Formule, GPS obrada, puls, tempo, API i navigacija ostali su isti.

Izvorni testovi sada koriste V3 navigaciju i otvorene odjeljke Pregleda. Provjeravaju RPE u zaglavlju i osjećaj u kontekstu. Nakon provjere jednakosti uklonjene su samo dvije kopije iz V3 testova. Jedinstvene provjere opterećenja i navigacije ostaju.

## Provjera

- Prije popravka 15 neuspjeha u 48 paralelnih proba bez traga. Nakon popravka 48/48. Namjerno izazvan redoslijed prije 0/9, poslije 9/9. Završno 24/24 po pregledniku. Prva serija imala je jedno prekoračenje vremena pri početnom učitavanju u Firefoxu.
- Python 910/910, Node 43/43 i Svelte bez pogrešaka ili upozorenja. Playwright 216/216 ciljanih provjera i 99/99 integracijskih na sedam širina od 320 do 1440 px. Dodatno 186 provjera prije i 186 nakon aktivacije te 27 provjera usporedbe na aktivnom paketu. Serije se preklapaju. WebKit pri 1366 px povremeno registrira pritisak i otpuštanje na različitim stavkama bočne navigacije. Reproducirano i na prethodnom V3. Ponovljena cijela serija i provjera s vidljivom kontrolom prošle su. Ostala ograničenja navedena su u `verification.json`.
- Očuvano je svih 13 alata V3, uključujući šest zaštićenih, postojeći prikaz VO₂ max, Pregled, Prehranu i Laboratorij. Aktivna sučelja provjerena su sa sintetičkim odgovorima. Stvarni arhiv, API dnevnika treninga i tjedni plan provjereni su čitanjem. Nije bilo upisa u korisničke obrasce.
- Lokalna i privatna HTTPS adresa poslužuju svih 187 datoteka te 49 resursa iz V3 i 53 dodatna resursa. Provjerena je zamjena stare ulazne stranice u PWA predmemoriji. OpenAPI ostaje na 162 putanje i 188 operacija. Poslužitelj nije ponovno pokretan. SQLite 21 ima uredan integritet i strane ključeve. Sadržaj svih 53 tablica ostao je jednak tijekom aktivacije. Lokalni dodatak za Prehranu ostaje izvan Gita.

## Povrat na neposredno prethodno izdanje

Lokalni paket `backups/GPS-20261217-run-analysis-v2-maintenance-01/` sadrži oba frontenda, prijašnji HTML, manifest, izvorni kod, lokalni dodatak i kontrolne zbrojeve. Prije posebno odobrenog povrata potvrditi da je ovo i dalje aktivno izdanje, da nema kasnijih izmjena ili paralelne aktivacije i da se SHA-256 skripti podudaraju s manifestom. Iz glavne kopije pokrenuti

```powershell
py -3.14 -X utf8 -B backups/GPS-20261217-run-analysis-v2-maintenance-01/deliver.py rollback
```

Skripta vraća prethodni HTML uz sačuvane resurse i provjerava oba pristupa. Ne mijenja korisničku bazu. Usklađivanje izvora u Gitu zaseban je postupak. Razvoj Analize trčanja ponovno je pauziran uz zaštitu izvornog razgovora.

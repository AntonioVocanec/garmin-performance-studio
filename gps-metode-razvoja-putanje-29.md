# Garmin Performance Studio – povijesni i redovni GPS zapisi
2026-12-29

### 2026-12-29 | Aktivnosti svih sportova | Privatne GPS putanje

- Sažeci aktivnosti i intervali nisu sadržavali koordinate. Jednokratni posao koristio je potvrđeni račun i postojeći MCP nakon dovršenog ciklusa. Izvorni popis s oznakom `hasPolyline` pokrio je cijelu lokalnu bazu i starije aktivnosti. Potvrđena je cjelovitost punih putanja s vremenom svake točke te zasebno evidentiran izostanak GPS-a. Dopuna je završila unutar šest sati. Privremeni izvršni alat uklonjen je nakon provjere, bez promjene redovnih ograničenja.
- `garmin_mcp_source.py` i `studio_analytics/mcp_gps_companion_contract.py` registriraju `get_studio_gps_catalogue` i `get_studio_activity_gps`. Ugovor vraća sažetak s dostupnošću bez koordinata. Preuzimanje pune rezolucije koristi jedan izvorni poziv i po potrebi lokalne nastavke. Potvrđena odsutnost ne troši zahtjev za putanju. Nepoznata dostupnost razlikuje se od potvrđenog izostanka i tehničke pogreške.
- `studio_analytics/mcp_activity_refresh.py` koristi redovni posao recent_activity. Sažetak ima prednost, zatim GPS i detalji. Red traje preko restarta i granice dvaju dana. Svježe stranice imaju prednost pred provjerom naknadnih uvoza koja najviše jednom na sat koristi slobodan termin za jednu stariju stranicu. Zadržani su ograničenje od 256 rezervacija na dan UTC i razmak 337,5 sekundi. GPS nije obvezna dnevna mjera. `studio_analytics/gps_private.py` pohranjuje provjerene zapise u privatnu mapu activity-gps-v1 uz vezu računa i baze, kompresiju, kontrolni zbroj i atomsku zamjenu. Čitanje prije rezervacije sprečava dvostruki dohvat. Nema izlaganja koordinata kroz HTTP.
- Aktivno GPS-20261229-activity-gps-01. Prošla su 462 testa MCP-a uključujući osam integracijskih za GPS, devet testova privatne pohrane i ugovora, 14 provjera svježine i 20 testova objave. Obje adrese potvrdile su svih 221 datoteku i isti API. Potvrđena su 43 alata, 29 redovnih poslova i sačuvane datoteke za povrat. Prvi redovni katalog nakon objave potvrđen je jednim pozivom bez ponovnog dohvata spremljenih putanja. Obrada nove aktivnosti provjerena je na sintetičkim primjerima. Detalji u gps-activity-gps-20261228.

## Izvori

Privatni Wiki `gps-activity-gps-20261228`, izvorni kod i provjere navedeni iznad.

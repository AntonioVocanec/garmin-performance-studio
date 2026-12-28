# Garmin Performance Studio – povijest osobnih rekorda u trčanju
2026-12-28

## Izmjene i provjere od 26. prosinca

### 2026-12-26 | Trendovi i usporedbe | Povijest rekorda u trčanju

- Kartice Garminovih rekorda sada otvaraju lokalnu povijest po dionici do odabranog dana. `run_records.py` spaja provjerene prihvaćene rekorde i arhivu po ID-u aktivnosti. Ista aktivnost daje najviše jedan rezultat, uz prednost trenutačnog Garminova zapisa. Usporedba zahtijeva točan ID, datum i podržanu vrstu.
- `run_record_efforts.py` traži najbrži neprekinuti odsječak po proteklom vremenu, uključujući unutarnja stajanja. Na uzorkovanom zapisu provjerava i početke i krajeve, granice interpolira samo između poznatih mjerenja. Rezervna procjena koristi uzastopne pouzdane kilometarske prolaze. Najdulje trčanje koristi udaljenost aktivnosti. Profil i izvor podataka provjeravaju se pri čitanju. Nema novog spremanja ni poziva Garminu.
- `RunRecords.svelte` odvaja prihvaćene rezultate od procjena. Graf povezuje najbolji rezultat po datumu s retkom. Izbor u `RunComparisonLink.svelte` i `RunComparison.svelte` otvara A i nudi povratak. Ugovor je u APP_SHELL.md. Detalji provjera u gps-run-records-20261226.
- Razvojna provjera na osnovi f8fe98e6 s lokalnim izmjenama. Prvo otkrivena izostavljena pravila za profil u testu svježine i pomak prikaza pri učitavanju u stolnom WebKitu. Dopunjena evidencija izvora na zahtjev, zaštićena interakcija s karticama i ponovna provjera položaja nakon iscrtavanja grafa. Završno 69/69 Python, Svelte 0/0, Vite build, 36/36 Chromium i 12/12 za rekorde u Chromiumu, Firefoxu i WebKitu. Simulirane širine 320, 390 i 1366 px, bez stvarne arhive ili fizičkog uređaja. Starije detaljne zapise zbog ograničenja od 16 000 znakova čuvaju dvije povezane arhive.

- Aktivirano izdanje GPS-20261226-run-records-01 službenim postupkom uz restart nakon završetka ciklusa. Prošlo je 20/20 testova objave. Prije i poslije restarta zasebno je provjeren OpenAPI. Povrat razlikuje postojeću datoteku ruta i dva nova modula kojih prije nije bilo. Na obje adrese potvrđeni su HTML, svih 221 datoteka paketa i odgovor povijesti za 5 km. Pasivna provjera stvarne arhive potvrdila je poredak, jedinstvene aktivnosti i dostupnost podataka za usporedbu. Nije bilo povrata ni promjene radnika.

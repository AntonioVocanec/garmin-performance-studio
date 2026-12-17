# Analiza trčanja · vjetar na ruti

GPS-20261217-run-wind-local-01 · DEPLOYED & VERIFIED · 2026-12-17T13:54:27.446708+01:00

Prethodno izdanje `GPS-20261217-running-comparison-splits-01` · Git `070d5932d98b16a7f6b3c151124586bf2c4a8c50`. Implementacija `c75dc4c8b96feb834a950f4ea4be5caeb4b33ec7`. SHA-256 [manifesta](release-manifest.json) je `427ddbe6b3b4ec53a8bc19976e15a7258edd4436b3e42a671c084cf27d35e542`.

## Opseg

Kada prvi Garminov izvor za trag vrati 404, Analiza koristi postojeći dohvat iz Garmin Connecta. Za 401, 403, ograničenja i pogreške poslužitelja ne pokušava se alternativna prijava. Mjerenje bez GPS traga može imati regionalno vrijeme bez vjetra po dionicama. Ručno ponavljanje nakon neuspjeha zaobilazi nepotpune meteorološke odgovore.

Vrijeme se automatski dohvaća za odabrano trčanje na otvorenom, prikaz vjetra na dionicama i usporedbu rute. Postojeći aktivni red povijesti zadano uključuje vrijeme uz dnevno ograničenje i čuva izričitu pauzu. Za procjenu Open-Meteo prima dan i područje zaokruženo na 0,1°. Satne vrijednosti i sažetak ostaju u lokalnom direktoriju podataka trčanja, uz identitet aktivnosti i otisak traga. Zapis vremena ne sadrži GPS točke ili uzorke pulsa. Pri privremenom prekidu veze s Garminom prikazuje se označena spremljena procjena ako postoji. Nove dionice ne izvode se bez traga.

POST `/api/activities/{activity_id}/conditions/forget` briše lokalnu kopiju vremena za taj trening. Sažeci kilometara ostaju, a sljedeći dohvat može ponovno spremiti vrijeme. Zadržane su sve postojeće putanje i ugovori run-review i run-duel, datoteke Usporedbi i lokalni dodatak Prehrane.

## Provjera i ograničenja

[Rezultati](verification.json) obuhvaćaju 942 Python testa, provjeru tipova i izgradnju. U tri preglednika prošlo je 246 provjera prije aktivacije i 153 s aktivnim resursima te simuliranim API odgovorima. Skupovi se preklapaju. Simulirana usluga primila je jedan poziv za pet istodobnih zahtjeva te nula nakon pokretanja novog procesa. Na stvarnim treninzima potvrđeni su zamjenski dohvat traga, ponovno čitanje iz lokalne pohrane i vjetar na zajedničkim dionicama. U zasebnom procesu provjeren je spremljeni sažetak uz simulirani prekid veze.

Nakon restarta obje adrese poslužuju po 192 datoteke i 53 dodatna resursa prethodne verzije. Provjerene su 164 API putanje. SQLite ostaje na verziji 21. Otisci 53 tablice jednaki su tijekom aktivacije. Fizički uređaji i čitači zaslona nisu testirani. Model vjetra predstavlja procjenu za područje. Pokrivenost ovisi o dostupnosti GPS traga i satnih podataka.

## Povrat

Uz provjeru aktivnog izdanja i odobrenje koristi `py -3.14 -X utf8 -B backups/GPS-20261217-run-wind-local-01/deliver.py rollback` iz glavne kopije. Sačuvani su prethodni kod, resursi, skripta za restart i lokalni dodatak. Povrat mijenja radne datoteke i ponovno pokreće servis. Ne prepisuje bazu, lokalne zapise trčanja ili povijest Gita.

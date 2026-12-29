# Garmin Performance Studio – Prehrana i Race Predictor
2026-12-29

## Izmjene i provjere od 27. prosinca

### 2026-12-27 | Prehrana i sinkronizacija | Provjera mirovanja prethodnog dana

- Ranije je postojanje podataka nakon ponoći bilo dovoljno za prihvaćanje nepotpunog sažetka. U `studio_analytics/mcp_refresh_jobs.py` posao prior_summary sada provjerava zajedničko vrijeme očitanja, potpunost i zbroj triju polja te prekratak raspon kada ga izvor navede. Kod sumnje odgađa potvrdu do idućeg lokalnog termina (06, 12, 18 ili ponoć), uz postojeći raspored i zaštite. Ne prepisuje ranije podatke. U ponoć se mijenja referentni dan.
- `nutrition/mcp_daily_energy.py` i `local_garmin.py` označavaju mirovanje ispod polovice medijana najmanje tri prethodna očitanja provjerena nakon ponoći u zadnjih sedam dana. Medijan služi samo za otkrivanje odstupanja. Cilj ostaje prethodni završeni dan mirovanja uz aktivne kalorije odabranog dana. `garmin_adapter.py` i `routes.py` usklađuju status procjene i trendova. NutritionCharts i TrendDays prenose privremen ili nedostupan cilj. Zamrznuti ciljevi ostaju sačuvani.
- Aktivno GPS-20261227-energy-base-01. Prošli su 199 testova Prehrane, 52 provjere sinkronizacije i povezanih modula, Svelte bez pogrešaka i upozorenja, Vite, 16 Chromium scenarija i 20 testova objave. Na obje adrese potvrđeni dnevni cilj, procjena energije, profil, dnevnik, trendovi, nepromijenjen OpenAPI i svih 221 datoteka. Odgoda kroz ponoć provjerena na sintetičkim podacima. Detalji u gps-energy-base-20261227.

### 2026-12-27 | Race Predictor | Odabrani dan u karticama

- Ranije je graf mijenjao samo opis točke. U `frontend/src/lib/raceHistory.ts` odabir datuma sada osvježava iste kartice u `frontend/src/legacy/dashboard.ts`. Početno označavanje zadnje točke čuva aktualne vrijednosti. Izričit odabir koristi samo redove za taj dan i provjere iz raceWindow. Za nedostajuće ili proturječne vrijednosti prikazuje se crtica. Prikaz je vezan uz datum na grafu, bez promjene glavnog datuma, novih upisa ili zahtjeva.
- `frontend/index.html` i `frontend/src/styles.css` razlikuju povijesni datum i nude povratak na aktualne procjene. Na 390 px dulja oznaka pomicala je graf. Nakon prilagodbe oznake i retka s gumbom izmjeren je isti položaj grafa na širinama 320, 390 i 1366 px. Regresijska provjera u `tests/e2e/race-prediction-history.spec.ts`.
- Aktivno GPS-20261227-race-date-01. Prošli su 4/4 Node, Svelte bez pogrešaka i upozorenja, Vite, 12/12 Playwright (Chromium, Firefox i WebKit), 20/20 testova objave, provjera 221 datoteke na obje adrese i 3/3 provjere simuliranog dodira s testnim podacima na objavljenom paketu. Fizički uređaj nije provjeren. Detalji u gps-race-date-20261227.

### 2026-12-27 | Race Predictor | Tempo uz procjenu vremena

- Kartice, odabrana točka na grafu, njezin pristupačni opis i tablica prikazuju vrijeme i prosječni tempo, primjerice 19:11 (3:50/km). U `frontend/src/lib/raceHistory.ts` funkcija `racePrediction` prepoznaje dionicu po oznaci, dijeli sekunde s 5, 10, 21,0975 ili 42,195 km i koristi postojeće zaokruživanje na sekundu. Nepoznata oznaka zadržava samo vrijeme. `frontend/src/legacy/dashboard.ts` koristi istu funkciju. Os grafa i osobni rekordi ostali su nepromijenjeni. Nema novog čitanja ni spremanja.
- Aktivno GPS-20261227-race-pace-01. Prošli su 4/4 Node, Svelte bez pogrešaka i upozorenja, Vite, 12/12 Playwright (Chromium, Firefox i WebKit), 20/20 testova objave te 3/3 provjere aktivnog paketa sa simuliranim podacima na 320, 390 i 1366 px u Chromiumu. Na obje adrese potvrđena je svaka od 221 datoteke. Fizički telefon nije testiran. Detalji u gps-race-pace-20261227.

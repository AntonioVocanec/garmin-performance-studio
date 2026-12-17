# GPS-20261217-nutrition-planner-goal-01

17. prosinca 2026. · DEPLOYED & VERIFIED

Izvor builda je `c74662301367b904edae23f299fb90fb972be0f3`. Prethodno aktivno izdanje bilo je `GPS-20261217-nutrition-resting-01`, uz prethodni master `959fb2da43d7e26375f1d69c45e41c6006be6704`.

## Prehrana · Planer obroka i zaključivanje

Planer koristi cilj iz dnevnika. Garminova predmemorija ovisi o rasponu datuma. Čitanje razdoblja i zaključivanje sada zasebno dohvaćaju cilj odabranog završnog dana istim ključem kao dnevnik. Za povijest ostaje skupni dohvat. Kod zaključivanja povijest dobiva ostatak zajedničkog vremenskog ograničenja od jedne sekunde. Ručni i ranije zaključani ciljevi ostaju sačuvani.

## Provjera i aktivacija

- Typecheck bez pogrešaka i upozorenja. U izolaciji prošao 151 backend test uključujući različito svježe sažetke za jedan dan i za razdoblje, potvrdu dnevnika i odstupanja za 7 i 28 dana. Prošlo je 39 scenarija u Chromiumu uključujući prošireni katalog i po tri u Firefoxu i WebKitu. Fizički uređaji OPEN.
- Zadržan je identičan produkcijski frontend. Pri prvom otvaranju Planer je prikazao „Bez cilja” unatoč dostupnom cilju u Trendovima. Ponovljena provjera prošla je na obje adrese. Zasebna dorada prvog otvaranja slijedi u izdanju 02. Nakon SQLite kopije servis je ponovno pokrenut. Integritet i strani ključevi uredni, nema razlika u 31 tablici prehrane. Na obje adrese potvrđeni su health, 164 rute i 193 datoteke. Chromium je na 1366 i 390 px provjerio preostale kalorije u Planeru, dnevni cilj, profil i Trendove bez upisa. Service worker bio je blokiran.

## Povrat

U glavnoj kopiji, dok je ovo izdanje aktivno, pokrenuti `py -3.14 -B backups/GPS-20261217-nutrition-planner-goal-01/deliver.py rollback`. Skripta vraća prethodni ulazni HTML i modul ruta, ponovno pokreće servis i provjerava resurse. Zadržati aktivnu bazu s novim unosima i resurse za otvorene tabove. Provjeriti obje adrese i zasebno uskladiti Git i evidenciju izdanja. Kopija baze nalazi se u `backups/GPS-20261217-nutrition-planner-goal-01/database.sqlite3`.

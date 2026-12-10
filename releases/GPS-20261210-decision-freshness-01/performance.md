# Završni popravci svježine i sinkronizacije

## Ponašanje i ponovljive provjere

| Scenarij | Prije popravka | Očekivanje na ovom izdanju | Regresija |
|---|---|---|---|
| RHR spremljen prije 10 sati, novi uspješan dnevni sažetak s Body Batteryjem | Vrijeme pokušaja izvora dalo je starom RHR-u status svježeg dokaza | RHR zadržava izvornu vrijednost i vrijeme. Za odluku su dostupni HRV i san. Ponovno izmjeren isti RHR dobiva novo vrijeme. | test_training_decision.py |
| Povratak u otvoreni Pregled s promijenjenim polazištem | Isti datum nije pokretao čitanje, pa je naziv mogao pripadati novijem polazištu od nalaza | Odluka vrijedi za datum, ID i način usporedbe na traci. Skriven odjeljak čeka povratak. | decision-sync.spec.ts |
| Ručno osvježavanje i povratak iz pozadine | Nakon završetka sinkronizacije prikaz je mogao zadržati raniji lokalni račun | Objavljena snimka ili noviji pokušaj uz zadržan dashboard poništava rezultat. Povezani događaji pokreću jedno čitanje u otvorenom odjeljku. | decision-sync.spec.ts |
| Istek svježine ili ponoć u Zagrebu | Otvoreni rezultat čekao je korisničku interakciju | Poslužitelj vraća vrijeme sljedeće provjere. Odabrani datum ostaje isti i po potrebi prelazi u retrospektivni prikaz. | test_training_decision.py, decision-sync.spec.ts |
| Ranije potvrđeni osjećaj | Vrijeme potvrde nije bilo vidljivo i nije ograničavalo uporabu starijeg unosa | Vrijeme je vidljivo u Zagrebu. Nakon četiri sata potrebna je ponovna potvrda. Ranije prijavljena bol ili bolest ostaje razlog za procjenu. | test_training_decision.py, training-decision.spec.ts |
| Povijesne vrijednosti i reference | Datum pokušaja i datum dohvata mogli su se različito tumačiti | Datum stvarnog dohvata, pokušaj i njegov ishod prikazuju se zasebno. Valjana prethodna mjerenja ostaju dostupna osobnoj povijesnoj referenci. | test_recovery_context.py, test_training_decision.py |
| Krajnji gumb na 320 px | Prirodna širina glavnih stavki prelazila je rub navigacije za 6,4 px | Na širinama do 340 px manji je unutarnji vodoravni razmak. Test provjerava i tekst u gumbu i gumb unutar navigacije. | bottom-navigation.spec.ts |

Kontroler navigacije ostaje `dashboardViews.ts`. Za test odredišta „Oprema” provjerava se da je naslov vidljiv i dostupan na mjestu dodira. Prijašnji test tražio je najmanje 105 px praznine iznad naslova, ostatak nekadašnje gornje navigacije.

## Podaci i korisničke provjere

Četverosatni rok je proizvodno pravilo za potvrdu osjećaja. Subjektivna prijava ostaje u otvorenoj sesiji. Za mjerenja vrijedi postojeći petominutni rok današnje svježine. Novo vrijeme izrade odluke označava lokalni izračun. Redovni gumb „Osvježi podatke” koristi postojeći koordinirani postupak sinkronizacije.

Faza 14 imala je tri vrste prehrambene usporedbe u jednom 365-dnevnom prikazu, od kojih je nula bila dostupna. Tri prozora audita faze 13 daju devet evaluacija. Prioritet provjere pojedinačnih namirnica, verzija i izvora ostaje u privatnom popisu ugljikohidrata.

Fizički Android ostaje otvorena provjera. Na telefonu otvoriti Pregled preko uobičajenog pristupa, unijeti osjećaj, otvoriti i zatvoriti tipkovnicu, skrolati do lokalnog čitanja, promijeniti polazište u Treningu te vratiti aplikaciju iz pozadine. Provjeriti da sustavska traka ostavlja slobodan prostor i da prikaz odgovara istom datumu i polazištu.

## Povrat

Lokalna kopija `backups/GPS-20261210-decision-freshness-01` sadrži konzistentnu snimku SQLitea, prethodno produkcijsko sučelje s donjom navigacijom, zahvaćene izvorne datoteke i verificirani frontend paket. Za povrat zaustaviti zadatak Garmin Performance Studio, vratiti backend iz previous-source i index.html iz previous-live-dist te ponovno pokrenuti isti zadatak. Hashirane resurse obaju izdanja ostaviti dostupnima. Provjeriti manifest izdanja GPS-20261210-bottom-navigation-01 i zdravstvenu rutu preko lokalnog i Tailscale pristupa. Budući da nema migracije, povrat aplikacijskog koda zadržava aktualnu bazu i kasnije korisničke zapise.

Rezultati mjerenja i provjera za ovu isporuku nalaze se u priloženim benchmark.json, verification.json i local-activation.json.

Provjera preduvjeta povrata dostupna je lokalno pokretanjem `rollback.ps1` u direktoriju te kopije. Izričiti argument `-Apply` vraća prethodno izdanje nakon provjere aktivnog izdanja i identiteta zadatka.

## Izmjerena razlika

Osam izmjeničnih učitavanja po verziji u Chromiumovu prozoru od 390 × 844 px koristilo je iste sintetičke odgovore, isti lokalni API i novu stranicu za svako ponavljanje. Medijan vremena do spremnog Pregleda bio je 289,9 ms prije i 293,2 ms poslije. Medijan od otvaranja odjeljka do vidljivog rezultata bio je 180,3 ms prije i 204,4 ms poslije. Medijan od slanja zahtjeva do početka odgovora lokalnog API-ja bio je 11,4 i 8,7 ms. Zatvoreni odjeljak pokrenuo je nula zahtjeva u svih 16 prolaza. Prvo otvaranje pokrenulo je jedan lokalni zahtjev u svakom prolazu. Prozor od 40 ms za objedinjavanje događaja dio je vremena otvaranja. Mjerenje opisuje ovaj QA postav.

Završni build prošao je 274 backend testa, 261 Chromium scenarij i 15 odabranih Firefox scenarija. Četiri scenarija sinkronizacije dodatno su ponovljena u svakom pregledniku s izričitom provjerom fokusa i vraćenog skrola. Typecheck je završio bez grešaka i upozorenja. Vite i dalje ispisuje upozorenje o veličini izlaznog paketa.

Produkcijska kartica otvorena prije aktivacije ostala je otvorena kroz promjenu izdanja. Naknadno je učitala sedam resursa, otvorila glavne module i pročitala odluku preko novog backenda. Na novoj verziji provjeren je i prijenos stvarnog odabranog polazišta iz povijesti u Pregled na istom datumu. Ukupno je na produkciji provjereno 66 novih manifestiranih datoteka i 20 ranijih resursa na svakom od dvaju pristupa.

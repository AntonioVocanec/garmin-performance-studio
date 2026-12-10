# Završna provjera faze 14

Nad jednom izoliranom snimkom 20 ponavljanja dnevnog izračuna bez polaznog trčanja imalo je medijan 7,30 ms i maksimum 10,57 ms. Po izračunu izmjereno je 12 SELECT upita. Lokalni produkcijski API u 20 ponavljanja imao je medijan 13,66 ms i maksimum 44,01 ms. Za izričito odabrano polazno trčanje pet ponavljanja imalo je medijan 20,01 ms. Odgovor je provjeren prema kanonskoj povijesti istog trčanja.

Na istim sintetičkim podacima, osam novih pregledničkih konteksta po izdanju, izmjeničnim redoslijedom, dalo je medijane otvaranja Pregleda 284,3 ms prije i 289,5 ms poslije. Broj zahtjeva za podršku odluci pri početnom učitavanju bio je nula u svih 16 prolaza. Od klika do prikaza konteksta prošlo je medijalno 183,3 ms uz jedan lokalni zahtjev. Četiri produkcijska smoke prolaza izmjerila su 161, 96, 87 i 227 ms. Za osnovno odlučivanje koriste se lokalne funkcije bez Garmin, FIT ili AI poziva.

Prošlo je 269 backend testova i puni paket od 248 Chromium scenarija. Dodatno su u Chromium i Firefox preglednicima provjereni zakašnjeli zahtjev prethodnog datuma i širine 320, 360, 390 i 1440 px. Ciljani Firefox paket uključio je i oporavak i prehrambene obrasce. Prva Firefox provjera otkrila je izostavljeno polje ok u API odgovoru. Nakon ispravka cijeli je paket verificiran sa stabilnim dovršenim buildom. Svelte provjera završila je bez dijagnostika. Vite je izradio produkcijski paket uz upozorenje o veličini izlaznog paketa.

Produkcijski prolazi u oba preglednika obuhvatili su Pregled, Trening, Laboratorij i Prehranu. Širina 390 px bila je emulirana preko Tailscalea, a 1440 px korištena je lokalno na računalu. Na oba pristupna puta provjereni su sažeci svih 66 datoteka. Za ovu fazu nema rezultata na fizičkom Androidu.

Prije aktivacije izrađena je provjerena online kopija baze, stari dist i kopija pogođenih izvora u direktoriju backups/GPS-20261210-training-decision-01 na produkcijskom računalu. Za povrat zaustaviti isti verificirani zakazani proces, vratiti prethodne praćene izvore prema manifestu prethodnog izdanja i prethodni index, ponovno pokrenuti proces te provjeriti health, resurse i SQLite integritet. Kasnije korisničke zapise treba sačuvati. Ovo izdanje koristi postojeću shemu 18. Dnevna provjerena kopija postoji i na zasebnom lokalnom disku D:.

Dokument TRAINING_DECISION.md sadrži pravila, vodič za korisnika i pregled svih 14 faza. Preporučeno je razdoblje normalnog korištenja uz evidentiranje korisničkih zapažanja o prikazu, dostupnosti i korisnosti odluke.

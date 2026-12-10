# Usporedba trčanja

## Izvor i razdoblje

Popis aktivnosti u Trening & Load čita lokalne tablice `activities`, `analytics_activity_snapshots` i pokrivenost arhive. Datum, udaljenost, trajanje, tempo, prosječni puls i ukupni uspon dolaze iz arhiviranog Garminova sažetka. Dinamika i izvorni početak dolaze iz pripadajućeg JSON sažetka. Otvaranje objašnjenja ne dohvaća trag ni pojedinačne aktivnosti od Garmina.

`normalize_activity_item` računa sekunde po kilometru kao trajanje u sekundama × 1000 / udaljenost u metrima. Nije utvrđeno uključuje li to trajanje sve pauze za svaki izvor. Sažetak ne daje zasebnu pouzdanu osnovu za tempo u kretanju i tempo prema ukupnom proteklom vremenu. Puls je Garminov prosjek aktivnosti. Nedostajući uspon je nepoznat, dok je izmjerenih 0 m valjano.

Produkcijski prozor počinje sedam kalendarskih dana prije odabranog datuma. U Treningu se uključuje i ranija aktivnost istog dana samo kada oba zapisa imaju usporedivo izvorno vrijeme početka. Jednak početak, datum bez sata i miješanje lokalnog vremena bez zone s vremenom sa zonom isključuju takav par. Prehrana zadržava prethodnih sedam završenih kalendarskih dana radi postojećeg prikaza dnevnika. Oba modula koriste isti klasifikator parova. Ručni odabir do pet aktivnosti zadržava širu pretragu po nazivu i prijedloge po udaljenosti.

## Odabir i statistika

Klasifikacija prepoznaje Garminove podtipove running, trail_running, track_running i treadmill_running. Podtip mora biti jednak. Obično trčanje i traka čine različite skupove. Svrha treninga (lagano, oporavak, dužina, tempo, intervali ili utrka) nije pouzdano kodirana u tim podtipovima. Ime treninga nije kriterij. Podloga, temperatura, vrijeme, pauze i struktura intervala nisu potvrđene okolnosti usporedbe. Prosječna snaga postoji samo za dio aktivnosti.

Osnovni kriteriji su pozitivna udaljenost, tempo i puls te nenegativan uspon. Razlika udaljenosti je do 10 % udaljenosti odabrane aktivnosti, a razlika ukupnog uspona do 20 m. Za tempo je prag razlike pulsa 5 bpm, za puls je prag razlike tempa 10 s/km. Sve granice uključuju jednakost. Za ponovljeni ID odbacuju se sve pojave tog kandidata. Odabrani ID ne ulazi u broj kandidata. Evidentira se prvi odlučujući razlog isključenja po retku i skupini.

Za tempo je referenca medijan. Za puls je referenca aritmetička sredina radi kontinuiteta s Prehranom. Obje skupine imaju i medijan, minimum i maksimum. Od četiri opažanja nadalje dostupni su kvartili s linearnom interpolacijom na indeksu (n−1)p. Četiri je prag za prikaz raspodjele, bez ocjene pouzdanosti. Jedna aktivnost omogućuje izravnu usporedbu. Razlika je aktualna vrijednost minus referenca, pa negativan rezultat tempa znači brži tempo. Postotak koristi referencu kao nazivnik i izostavlja se kada je nula.

## API i jedinice

Postojeći GET `/api/analytics/activities` vraća i `comparison` za prvi odabrani ID. Pretraga, stranica popisa i granica od 365 dana ne skraćuju referentni skup. Bez odabira rezultat je null. Ugovor nosi verziju `prior7-run-match-v1`, ID, datum, naziv, sport, podtip, početak i kraj razdoblja, vrijeme arhiviranja i primijenjene pragove.

- `groups` ima dvije skupine. Svaka sadrži razmotrene, prihvaćene i isključene retke, razloge i broj isključenja, prihvaćene ID-eve i osnovne podatke s razlikama kandidata prema odabranom treningu. Agregati uključuju broj, aktualnu vrijednost, referencu, vrstu agregacije, medijan, krajeve raspona, kvartile, potpisanu i apsolutnu razliku, relativni postotak i status.
- `measurementCoverage` navodi dostupnost četiriju potrebnih mjerenja i broj razmotrenih redaka s pojedinim mjerenjem. `archiveCoverage` navodi broj potpuno dohvaćenih datuma i vremena dohvata. Razdoblje dodiruje osam datuma uključujući djelomični završni dan. Arhivirani podaci ne podrazumijevaju aktualnu sinkronizaciju.
- `dynamics` koristi skup za puls pri sličnom tempu i zaseban nazivnik za kadencu (spm), kontakt s tlom (ms), vertikalnu oscilaciju (cm), vertikalni omjer (%), duljinu koraka (m) i snagu (W). Svaka dostupna metrika koristi medijan vlastitih opažanja. Standardizirane jedinice prolaze bez nove pretvorbe. Bez aktualne vrijednosti ili reference nema odstupanja. Predznak biomehaničke razlike ne ocjenjuje formu.

## Provjera i povratak

Sintetički testovi i mjerenja za 7, 14, 28 i 56 dana nalaze se uz release. Udio prihvaćenih u konstrukcijskom primjeru nije procjena učestalosti usporedivih treninga korisnika. Prije razmatranja promjene prozora treba provjeriti pokrivenost različitih treninga na reprezentativnom uzorku.

Za povratak zaustaviti zadatak Garmin Performance Studio, vratiti backend datoteke iz previous-source verificirane kopije, objaviti prethodni index.html iz previous-live-dist i ponovo pokrenuti zadatak. Provjeriti health, izvorne resurse i glavne module lokalno i preko Tailscalea. Shema baze je nepromijenjena, pa povratak koda ne zahtijeva vraćanje starije korisničke baze.

## Povijest usporedivih trčanja

Metoda anchored-run-history-v1 uspoređuje svako ranije trčanje s jednim odabranim treningom. Ako je njegov puls 140 bpm, 135 i 145 bpm zadovoljavaju isti kriterij. Međusobna razlika tih dvaju treninga iznosi 10 bpm. Graf prikazuje izvorne arhivirane vrijednosti. Polazni dijamant izdvojen je iz broja povijesnih aktivnosti i datuma.

Jedno lokalno transakcijsko čitanje obuhvaća prethodna 84 kalendarska dana i ranije poznate početke na završni datum. Pokrivenost cijelih datuma i pokrivenost arhive završnog dana vraćaju se odvojeno. Klasifikator, jedinice, kriteriji i čitanje ispravljenih datuma dijele se s kratkoročnom usporedbom. Otvaranje povijesti pokreće jedan lokalni zahtjev. Promjena metrike koristi drugi skup istog odgovora.

## Opisna usporedba na traci

Polazno trčanje podtipa `treadmill_running` nudi akciju **Usporedi zabilježene treninge na traci**. Parametar `treadmill=true` aktivira politiku samo za taj podtip na postojećim rutama aktivnosti i povijesti. Zadano vrijedi dosadašnja usporedba. Kratka metoda ima identifikator `prior7-treadmill-recorded-v1` ili `prior28-treadmill-recorded-v1`, a povijesna `anchored84-treadmill-recorded-v1`.

Klasifikator provjerava isti podtip, pozitivan tempo, puls i udaljenost te dopušta razliku udaljenosti od 10 % polazišta. Tempo se uspoređuje pri pulsu unutar ±5 bpm i agregira medijanom. Puls se uspoređuje pri tempu unutar ±10 s/km i agregira aritmetičkom sredinom. Dinamika koristi drugi skup i vlastitu pokrivenost za svaku metriku. Datum, poznati raniji početak istog dana, duplikati i granice prozora obrađuju se istim putem kao kod vanjskih trčanja. Nepoznat uspon ostaje null. Kriterij ascentMeters je null za opisnu metodu na traci.

Ugovor za polazište daje treadmillContext, a svaki prihvaćeni član daje conditions s opisom dostupnosti i differingFields. Nepoznato se predstavlja s null. Potvrđena različita vrijednost daje different. Podudarnost svih evidentiranih polja daje confirmed samo za ta polja. Nepotpuna evidencija daje partial, a odsutna unknown. Polja predstavljaju potvrđeni usporedivi nagib (%), identitet trake, kalibraciju te izvor brzine i udaljenosti. Promjenjivi ili neprovjereni profil nagiba nema jednu potvrđenu vrijednost. Zabilježeni uspon, povezani senzor i podtip sami ne određuju ova polja.

Na pregledanoj snimci svih 92 trčanja imaju udaljenost, trajanje, tempo i puls. Za svaku od šest metrika dinamike vrijednost postoji u 85 zapisa. U katalogu nema uspona, potvrđenog nagiba, identiteta trake, izvora brzine ili udaljenosti ni potvrde kalibracije. Za te aktivnosti nema lokalne RPE ocjene ni bilješke. Tri spremljena detaljna primjera i njihovi FIT zapisi imaju podatke o izvedenim krugovima. U dva primjera 16 izvedenih krugova ima indeks koji odgovara stvarnom zapisu workout koraka. U sva tri detaljna sažetka postoji pozitivna Garminova RPE vrijednost; lokalna RPE tablica ima zasebno podrijetlo. Pokrivenost ostatka izvorne Garmin povijesti ostaje nepoznata.

Za buduće bilježenje uvjeta moguće je proširiti postojeći unos uz RPE i bilješku povezanu s activity_id. Korisnik bi zasebno evidentirao opremu, konstantan ili promjenjiv nagib, prikazanu brzinu, izvor udaljenosti i kalibraciju. Svaka vrijednost treba nositi podrijetlo. Postojeće slobodne bilješke i povijesne aktivnosti ne popunjavaju ova polja automatski.

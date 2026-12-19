# Training Status

**Trening & Load → Izvedba → Training Status** (`#training-status`) nalazi se između Analize trčanja i VO₂ Max. Sažetak u Opterećenju i Pregled nisu izmijenjeni.

Alat prikazuje status na odabrani datum, a ispod njega vremensku crtu kroz 7, 28, 90 ili 365 kalendarskih dana (zadano 28). Godišnji se prikaz prelama u mjesečne redove, s jednom kategorijom po danu. Oba su kraja uključena. Datumi prate odabrani dan Studija u vremenskoj zoni Europe/Zagreb. Odabir dana na crti mijenja samo detalj, ne datum cijelog dashboarda. Boja nije jedina informacija: dostupni su tekst, legenda, dodir, kontrole za prethodni/sljedeći dan i standardne tipke klizača.

## Što predstavlja jedan dan

- To je Garminova kategorija, ne usporedba opterećenja, HRV-a ili rezultata aktivnosti. Službeni opisi: [Garmin Support](https://support.garmin.com/en-GB/?faq=VxKazDQ2mkAmDoQbJriEBA) i [Garmin Training Status](https://www.garmin.com/en-US/blog/fitness/garmin-training-status-and-how-to-use-it/).
- Studio primjenjuje vlastite intervale kao u VO₂ Max i Hill Scoreu; to nisu Garminovi intervali u Connectu. Zelena označava produktivan status, ljubičasta vrhunsku formu. Paleta prilagođena tamnoj temi nije garancija istih RGB vrijednosti kao na satu.
- Bez statusa (**Garmin**) i Pauzirano vrijede samo za izričito takav zapis. Nepoznata šifra nije nestalo očitanje. Dan bez zapisa nikada se ne nadopunjava iz drugog dana, pa čak ni iz `sinceDate`. Današnji status nije dokaz ranijeg statusa.
- Lokalna arhiva akutnog opterećenja ne sadrži dnevne kategorije Training Statusa. Bez povijesnog uvoza stari dani zato mogu biti prazni; 90 dana znači prozor, a ne jamstvo 90 izmjerenih statusa.
- Novo se očitanje bilježi uz **postojeći** uspješan dohvat metrika za isti kalendarski dan, ne samo kad se otvori novi alat. Ne prepisuje se praznim odgovorom, pogreškom ili podacima s drugog datuma. Drugi valjani status istoga dana zamjenjuje raniji. Ako redovno dohvaćeni trenutačni odgovor nosi stariji datum, prikazuje se samo na tom datumu; ne sprema se kao novi zapis za današnji datum.

## Pohrana i povrat

Privatna datoteka uz odabranu bazu, `<GARMIN_DASHBOARD_DB_PATH>-training-status.json`, sadrži samo verziju, ISO-datum i normaliziranu kategoriju. Nema sirovih Garminovih zapisa, identifikatora uređaja, ključeva ni zdravstvenih mjerenja. Jedan zapis po datumu; čita se najviše posljednjih 365 dana od današnjeg dana, a kod sljedećeg valjanog upisa uklanjaju se stariji zapisi. Oštećena datoteka ne prepisuje se, a greška očitavanja nije prazna povijest. Privremena datoteka i atomska zamjena štite od djelomičnog upisa u radu jednog poslužitelja.

`GET /api/analytics/training-status-history?day=YYYY-MM-DD` vraća do 90 dana lokalnih opažanja po zadanom, odnosno do 365 s parametrom `days=365` uz `Cache-Control: private, no-store`. Sam GET ne piše na disk i ne otvara Garminovu sesiju. Promjena razdoblja ne šalje zahtjev. Ne uvodi se migracija SQLite baze, automatski povijesni dohvat ni novi Garminov poziv.

Datoteka je lokalna i izvan Gita. SQLite sigurnosna kopija sama po sebi je **ne sadrži**. Pri prijenosu na drugi uređaj kopirati je zasebno uz odgovarajuću bazu; ne dijeliti je javno. Kod povrata aplikacije sačuvati novije zapise i korisničku bazu; prethodna verzija naprosto ne čita datoteku.

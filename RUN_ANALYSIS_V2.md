# Analiza trčanja V2

Alat se otvara iz Trening & Load, iz detalja aktivnosti ili preko `#run-analysis`. Odabir iz popisa trčanja postavlja i odgovarajući datum Studija. Kod više trčanja istog dana odabir je vezan uz ID i lokalni datum. Prečac za zadnju četvrtinu i povratak na početak dijele istu tipku kako bi se očuvao fokus. Sidra `#run-analysis-panel` i `#run-analysis-root` ostaju ista.

## Jedan odabir i četiri prikaza

Birač prikazuje naziv, datum i početak odabranog trčanja. Strelice uz birač prelaze na susjedne rezultate. Za drugi datum koristi kalendar, a za uži izbor **Pretraži i filtriraj**. Strelicama lijevo i desno u traci prikaza mijenjaš karticu. Home i End otvaraju prvu i zadnju.

- **Pregled** otvara svih 11 pokazatelja. **Manje pokazatelja** ostavlja udaljenost, trajanje, tempo i prosječni puls. Dodir pokazatelja otvara objašnjenje i izvor. Kad postoji dovoljno podataka, kratke opaske vode do izvedenih blokova, polovica ili sličnih trčanja. Uz rezultat možeš urediti napor, osjećaj i namjenu treninga.
- **Dionice** prvo otvara izvorne dionice sata kad postoje. Puni kilometri, radni intervali i procjena vjetra imaju zasebne izbore. Radni intervali slijede mjerene granice. Kad nedostaje detaljna serija, mogu ih prikazati usklađene dionice sata s potvrđenim ulogama, uključujući traku. Uloge zagrijavanja, rada, odmora, oporavka i rastrčavanja ovise o izvornim podacima. Neusklađene dionice sata mogu se međusobno usporediti, ali ne određuju položaj na karti. Dodir mobilnog retka otvara ostala mjerenja.
- **Pokazatelji** nude skupine za koje postoje podaci. Odaberi graf ili prikaži sve grafove. **Puls** uključuje raspodjelu zona za cijelu aktivnost. Prednost imaju zone sata. Ako ih nema, označena procjena iz FIT-a koristi granice iz profila samo uz neprekinuti mjerač i najmanje 95 % pokrića. Praznine se ne popunjavaju. U pripremi i oporavku dostupni su prehrana, san, opterećenje i sauna, ovisno o zapisima. Dnevnik otvara odgovarajući datum.
- **Usporedba** razlikuje slična trčanja, izravnu usporedbu s drugim treningom, istu dionicu ranijih trčanja, spremljena pitanja, osobne čimbenike i očekivanu izvedbu. Kod označenog raspona od najmanje jednog punog kilometra na otvorenom možeš prenijeti početak i duljinu u usporedbu. U sažetku se od odabranog trčanja oduzima referenca. U izravnoj usporedbi od A oduzima se trčanje u odgovarajućem stupcu.

**Postavke alata** čuvaju izvoz i uvoz uz potvrdu obnove. Odavde se izravno otvaraju povijest namjena i automatske provjere u Mojoj izvedbi te obrasci prehrane u Trendovima prehrane. Povratak čuva kontekst istog treninga. Promjena treninga čisti odabir raspona.

Strelice unutar **Pokazatelja**, **Dionica** i **Usporedbe** mijenjaju prikaz istog trčanja. Možeš dodirnuti oznaku iznad naslova, odabrati naslov za izravan skok ili prijeći prstom po zaglavlju. Na tipkovnici koristi ←, →, Home i End. Gesta je ograničena na zaglavlje kako bi povlačenje po grafu, karti ili tablici zadržalo svoju funkciju. **Pregled** zadržava sažetak i prikazuje prečace **Graf** i **Karta** kad su dostupni.

## Pregled i karta odabranog trčanja

Pri prelasku između udaljenosti i vremena zadržava se podloga istog trčanja. Promjena osi više ne mijenja visinu karte. Ako se veza sa Studijem prekine, podloga koju je preglednik već primio ostaje prikazana za pokriveni dio iste rute. Pokušaj ponovo izravno u karti ili se vrati u prozor nakon uspostave veze. Nova aktivnost nikad ne preuzima podlogu prethodne. Područje bez lokalnog pokrića ima zasebnu poruku.

Pretraži arhivu po datumu, nazivu ili udaljenosti. **Vrsta zapisa** filtrira treninge na otvorenom, traku, intervale, dionice sata, kilometre, sažetke, visinske profile i GPS rute. Odabir iz Pregleda otvara isto trčanje u Analizi. **Napor i osjećaj** sprema korisnikove izmjene kroz pregled aktivnosti u Studiju. Podaci sata ostaju sačuvani.

- Jedanaest pokazatelja ima objašnjenja i izvore. Procjena efektivnog VO₂max ovisi o dostupnim postavkama pulsa i preciznosti mjerenja. Izračuni razlikuju trajanje mjerača od ukupnog vremena aktivnosti. Moguće je da najnovije zone iz profila ne odgovaraju povijesnim zonama.
- **Oporavak** prikazuje sate koje je Garmin prijavio nakon vježbe. Postojeći dohvat Training Readiness zasebno arhivira očitanja označena kao `AFTER_POST_EXERCISE_RESET`. Nemaju ID aktivnosti. Studio koristi samo jednoznačno očitanje od završetka do uključivo 120 sekundi poslije, uz provjeru ostalih sportova i mogućeg prijelaza preko ponoći. Završetak uključuje pauze. Izostanak očitanja ili dvojba daju „Nedostupno”. Izmjerena nula ostaje nula. Današnje odbrojavanje i jutarnji podaci ne pripisuju se aktivnosti.
- Svijetla i tamna tema dijele neutralne površine, tipografiju i raspored. Odabir teme ostaje u pregledniku. Podloga karte ima vlastiti izbor.
- Pokazivač na grafu ili karti označava isti položaj. Klizač prikazuje vrijeme od prve GPS točke, uključujući pauze. Pomaže pri ponovljenom prolasku istom dionicom. Strelice pomiču odabir za 100 m, uz Shift za kilometar. Tipke + i − mijenjaju povećanje, a 0 vraća cijelu rutu. Esc uklanja odabir.
- Odaberi **Ruta**, **Puls**, **Tempo** ili **Snaga** i svijetlu ili tamnu podlogu. Kad su dostupne zone iz profila, puls slijedi njihove granice. Ostali prikazi dijele intenzitet na pet skupina prema pokrivenoj udaljenosti unutar treninga. Toplije boje znače veći intenzitet ili brži tempo. Legenda navodi pokriće i izvor. Prvo se koriste vremenska mjerenja usklađena s početkom GPS-a, zatim dionice sata ili puni kilometri. Samo tempo može imati zasebno označenu GPS procjenu kad izvornog zapisa nema. Siva isprekidana linija označava izostanak mjerenja, a prekid putanje nedostatak GPS položaja.
- Na grafu odaberi pune kilometre. Za isto mjesto u tijeku treninga, primjerice kilometre 3 do 5, usporedba prikazuje do pet prethodnih trčanja istog podtipa s najmanje 95 % pokrića svakog kilometra. To ne potvrđuje istu geografsku rutu. U usporedbi više aktivnosti dostupni su izvorni graf, prikaz po kilometrima ili intervalima te procjena VO₂max i Garminovo vrijeme oporavka.

### Kada će trčanje biti dostupno?

Kad Garmin objavi trčanje, Studio ga traži u redovnom desetominutnom ciklusu. U istom poslu za jedno trčanje čita sažetak, dionice sata, FIT, GPS i dostupne intervale. Već provjereni dijelovi ne preuzimaju se ponovno. Oprema može stići poslije. Ako je više trčanja preneseno odjednom, sljedeće dolazi na red u idućem ciklusu.

Otvorena Analiza provjerava novu verziju čim se mjerenja spreme. Na traci se dionice i grafovi mogu prikazati bez putanje. Nepotvrđenu putanju Studio ne izmišlja. Izračun vjetra po kilometrima i naknadna očitanja oporavka ovise o zasebnim izvorima.

Uspješna pojedinačna čitanja imaju razmak od četiri sekunde. Potvrđena lokalna stranica već otvorenog zapisa ne traži novo preuzimanje s Garmina. Zaštite računa, ograničenja Garmina i dnevni limit od 256 otvaranja izvora aktivnosti ostaju na snazi. Nepotpun podatak zadržava svoj rok za ponovnu provjeru. Deset minuta označava razmak provjera. Trajanje prijenosa ovisi i o Garminu.

Ako Windows privremeno blokira zamjenu zapisa zaštite, Studio još najviše tri puta pokušava zamijeniti istu lokalnu datoteku nakon 20, 50 i 100 ms. To ne otvara novi zahtjev prema Garminu. Trajna pogreška zadržava zaštitu.

### Što znače dionice i zone?

Ako sat ponovi početak u polju završetka, za razmak veći od jedne i manji od dvije sekunde do kraja Studio traži potpuni niz uzoraka svake sekunde i neovisnu potvrdu početka, vremena bez stanki i udaljenosti. Zadržava trajanje sesije i sve izvorne uzorke. Nepokriveno vrijeme ne pripisuje zonama.

Prosjeci dionica prikazuju se stupcima, a vremenske serije krivuljom. Pod Puls su vrijeme i postotak Z1–Z5 prema vremenu mjerača za cijeli trening, uključujući objašnjenje eventualne razlike. Prednost imaju zone iz Garmina. Kada je pokrivenost dovoljna, izvor može biti FIT puls uz pragove profila. Iz prosječnog pulsa dionice ne računaju se zone.

U usporedbi odaberi **Dionice sata** za izvorni redoslijed i posljednju kraću dionicu. Neusklađeni zbrojevi ostaju označeni. **Radni intervali** zahtijevaju dodatnu potvrdu rasporeda. **Kilometri** koriste postojeća mjerenja. Kad za kilometar postoji samo zapis vjetra, Studio zadržava vjetar i traži tempo i puls u drugim provjerenim izvorima. Praznine se mogu prikazati iz provjerenog FIT zapisa ili iz jedne dionice čiji početak, kraj i duljina odgovaraju punom kilometru unutar jednog metra, uz usklađen sažetak. Dopunska očitanja imaju oznaku izvora i ne utječu na zaključke o ekonomičnosti ni broju usporedivih kilometara.

### Podaci i privatnost

Od izdanja P2 birač najprije šalje `GET /api/analytics/run-catalog` sa zaglavljem `Prefer: return=minimal`. Odmah su dostupni provjereni identiteti, nazivi, datumi, udaljenosti i vrste trčanja. Ako poslužitelj vrati `pending: true`, birač u pozadini traži potpuni odgovor bez tog zaglavlja. Dok traje provjera, izostanak broja uzoraka ne znači da je dostupan samo sažetak. Nakon pogreške osnovni popis ostaje dostupan uz ponovni pokušaj.

Poslužitelj privremeno pamti samo brojače i oznake dostupnosti. Kod promjene računa, baze, retka aktivnosti, pripadajućih datoteka ili visinskog profila ponavlja provjeru pogođenih zapisa. Filtar GPS zasebno provjerava lokalni indeks jer putanja može stići tek nakon sažetka.

Naknadna dopuna dnevnog prikaza osvježava samo dijelove na koje utječe. Izmjena druge aktivnosti ili prehrane sama po sebi ne traži ponovno vrijeme za odabrano trčanje. Dovršena sinkronizacija može donijeti novi FIT, vjetar ili očitanje oporavka i kada se osnovni sažetak aktivnosti nije promijenio.

Pet GET ruta pod `/api/analytics` čita lokalnu arhivu za potvrđeni profil. Popis `run-catalog` ne sadrži putanje. `run-gps-index` vraća samo dostupnost na zahtjev filtra. `run-insights/{key}`, `run-map/{key}` i `run-kilometers/{key}` provjeravaju ID, datum i vrstu aktivnosti. Bez GPS zapisa prikazuje se razlog nedostupnosti. Relativna putanja i nazivi na karti i dalje su privatni podaci.

Karta koristi [izvadak Hrvatske iz Geofabrika](https://download.geofabrik.de/europe/croatia/index.html), [© OpenStreetMap contributors, ODbL 1.0](https://www.openstreetmap.org/copyright). Studio otvara `karte/croatia.offline.gpkg` u privatnoj mapi samo za čitanje. Javni paket sadrži devet lokalnih prostornih indeksa. Ne šalju se zahtjevi vanjskim kartografskim servisima. Kad podloga nedostaje, putanja ostaje vidljiva na pomoćnoj mreži.

## Kako čitati rezultate

- Birač pokazuje odabrano trčanje. Dostupnost izvora vidi se uz pripadajući pokazatelj. Zaključak razdvaja izmjereni rezultat od usporedbe s osobnim referencama. Sličan tempo i sličan puls odgovaraju na različita pitanja.
- Tijek ovog trčanja po kilometrima daje redoslijed unutar jedne aktivnosti. Dionice u odnosu na ranija trčanja prikazuju i podatke odabrane aktivnosti kad nema dovoljne povijesti za usporedbu. U intervalima se odvojeno prikazuju izvedba prema planu i mogući porast umora.
- Regionalni vjetar i projekcija vjetra duž rute imaju različito značenje. Izvor procjene i pokrivenost rute otvoreni su pri prvom prikazu. Ako nedostaje detaljna procjena, dostupna arhivirana komponenta čeonog vjetra prikazuje se po kilometrima s oznakom izvora. San i opterećenje imaju datum i osobnu referencu gdje postoji dovoljno podataka.
- Za nova trčanja na otvorenom red za vremenske podatke u „Mojoj izvedbi” koristi potvrđeni sažetak i lokalni GPS istog profila. FIT i položaj povezuju se po vremenu UTC. Tek kada je potvrđeno da FIT nije dostupan ili je izvan podržanih granica može se koristiti neprekinuta GPS putanja provjerene duljine. Na traci se uvjeti na otvorenom ne računaju.
- Uz uključenu dopunu arhive i vremenskih podataka obrada radi u pozadini unutar odabranog razdoblja, do 90 dana i do korisnikova dnevnog ograničenja. Dolazak izvora provjerava se bez trošenja vremenskog pokušaja. Nakon neuspjelog pokušaja za novo trčanje red može pokušati ponovno nakon sat vremena. Brisanje lokalne kopije za novije trčanje zaustavlja automatsko ponovno spremanje do ručnog dohvata.
- Open-Meteo dobiva samo područje zaokruženo na desetinku stupnja i dan UTC. Smjer kretanja i projekciju vjetra Studio računa lokalno. Graf prikazuje pune kilometre s najmanje 95 % pokrića. Plus znači vjetar u prsa, minus vjetar u leđa. U detaljima je i bočni vjetar te završna nepotpuna dionica. Nula označava izmjerenu ili modeliranu nultu komponentu. Nedostupna vrijednost ostaje prazna.
- U osobnoj usporedbi UH razlika se računa kao rezultat uz manji unos umanjen za rezultat uz veći unos. Retrospektiva prikazuje obratni smjer. Čitaj redoslijed ispisan uz pokazatelj. Bilanca je unos umanjen za potrošnju, a deficit potrošnja umanjena za unos. Povezanost ne dokazuje uzrok.

## Izvori dionica i granice mjerenja

Za izvorne dionice odaberi **Vrsta zapisa → Dionice sata**, izaberi trčanje i otvori **Dionice**. Usporedba A i B koristi izmjerene vrijednosti odabranih dionica. Ako se zbroj udaljenosti ili vremena razlikuje od sažetka iznad dopuštenog odstupanja (0,1 % ili najmanje 1 m odnosno 1 s), Studio prikazuje oba zbroja i računa prosječan tempo tablice iz samih dionica. Takve dionice imaju zasebne grafove tempa, pulsa ili snage po rednom broju kad su vrijednosti dostupne. Ne ulaze u prikaz na karti ili vremensku os. Puni kilometri ostaju zasebno dostupni kad ih arhiva sadrži.

`SectionReader` koristi putanje sažetka i detalja odabrane aktivnosti. Ako postoji valjan sažetak i servis za graf vrati HTTP 404, samo Analiza preko već prijavljene Garmin Connect sesije čita detalje iste aktivnosti, uz iste veličine zahtjeva. Primjenjuju se postojeća predmemorija, ograničenja dohvata i provjera identiteta. Zabrana pristupa i ograničenje poziva ne pokreću zamjenski dohvat. Nema novog API-ja, pohrane traga ili sheme.

`run_track` provjerava datum, UTC vrijeme, udaljenosti, aktivno vrijeme sata i valjanost susjednih uzoraka. `run_sections` reže samo valjane intervale na granicama dionice. Kad granica odgovara stvarnom uzorku, koristi se prvo vrijeme dosezanja te udaljenosti. Time rupa izvan dionice ne umanjuje njezinu vremensku pokrivenost. Stajanje na rezu pripada sljedećoj dionici, na stvarnom cilju završnoj. Pauza sata je isključena. Početak i kraj cijele aktivnosti zadržavaju stvarne vremenske granice.

Puls je ponderiran aktivnim sekundama s valjanim pulsom. Tempo se računa iz aktivnih sekundi i stvarno pokrivenih metara. Tempo u kretanju izostavlja stajanje. Pragovi pokrivenosti ostaju 95 %. Ispod 200 m završnica na grafikonu ostaje bez izračuna. Birač proizvoljne dionice prihvaća cijele metre od najmanje 1.000 m i dopušta završetak na cilju. Cijeli kilometri prikazani su u min/km. Nedostupne vrijednosti ostaju prazne.

## Provjera i zaštita

Sintetički podaci u `preview/run-analysis/seed.py` služe testu predznaka u `tests/test_run_interpretation.py`. Rubovi rupa, stajanje, nejednaki razmaci, pragovi te dohvat provjeravaju se u `tests/test_run_sections.py`. Dvostruki Enter pokriva `tests/e2e/run-purpose.spec.ts`. Za provjeru rada s osobnim podacima koristi samo ovlaštenu sesiju i objavi isključivo agregirane rezultate.

Po završetku individualne aktivacije razvoj je ponovno pauziran. Izmjene ponašanja dopuštene su samo u izvornom razgovoru `01a2694c-51c5-76c3-a459-289261351366`. Drugi razgovori mogu premjestiti cjelinu s napomenom i navigacijskom stavkom uz očuvanje identiteta, poveznica i povrataka.

# Vrijeme i vjetar na ruti

Za završeno trčanje otvori **Trening & Load → Analiza trčanja**. Možeš odabrati datum i jedno od trčanja tog dana ili otvoriti analizu iz detalja aktivnosti. Stara poveznica `#nutrition-training-context` vodi na `#run-analysis`. U Trendovima prehrane više se ne učitava analiza trčanja.

Na otvorenom se vrijeme i vjetar na ruti ocjenjuju zasebno. Otvori sažetak pa odaberi kilometar ili **Usporedi dionice**. Odaberi dvije različite dionice za usporedbu vjetra, tempa, pulsa i uspona. Zadnja dionica može biti kraća od kilometra. Ispod sažetka ostaju dnevnik, prethodno opterećenje, oporavak i usporedba s drugim trčanjima.

## Kako čitati oznake

| Oznaka | Vrijeme | Vjetar na ruti |
|---|---|---|
| Dostupno | Za vrijeme trčanja postoje temperatura, vlaga, kiša, brzina vjetra i udari te smjer kada vjetar puše. | Vremenski usklađen GPS trag i podaci o vjetru pokrivaju najmanje 95 % cijele udaljenosti i najmanje 95 % svake dionice. |
| Djelomično | Postoji samo dio vremenskih podataka. | Procjena postoji za dio rute. Uz dionice s prazninama prikazan je postotak pokrivenosti ili obavijest o nepoznatom vjetru. |
| Nedostupno | Nedostaje potvrđeno područje, vrijeme trčanja ili satni vremenski zapis. | Nema pouzdanih parova smjera kretanja i vjetra. |

Prag od 95 % pravilo je prikaza. Pokrivenost opisuje koliko je rute bilo moguće obraditi. Točnost lokalnog vjetra ovisi i o reljefu, zgradama i zaklonu. Usporedba s pulsom i tempom sama po sebi ne utvrđuje uzrok promjene rezultata.

## Izračun i ograničenja

- Poslužitelj provjerava identitet aktivnosti, početak u UTC-u, trajanje, udaljenost i redoslijed točaka. Preskače pauze, dugačke prekide i nepouzdane pomake. Početna lokacija bez traga može biti dovoljna samo za vrijeme.
- [Open-Meteo Forecast](https://open-meteo.com/en/docs) pokriva posljednjih sedam UTC dana. Za starija trčanja koristi se [Open-Meteo Archive](https://open-meteo.com/en/docs/historical-weather-api). Dohvat podržava završene aktivnosti do 48 sati. Temperatura i vlaga predstavljaju vremenski prosjek. Kiša i najjači udar odnose se na cijele sate koje je trčanje zahvatilo.
- Za svaku valjanu dionicu između GPS točaka procjenjuje se smjer vjetra na visini od 10 m interpolacijom satnih vektora. Smjer izvora vjetra projicira se na smjer trčanja i okomicu. U kilometarskom prosjeku vjetar u prsa i u leđa može se poništiti. Za bočni vjetar prosjek se računa iz apsolutnih iznosa. Težina svakog doprinosa je prijeđena udaljenost.
- Za zbroj metara svaka dionica pripada jednoj kategoriji. Ako je uzdužna komponenta manja od polovice brzine po apsolutnoj vrijednosti, vjetar je bočni. Preostale dionice označene su prema predznaku ili kao zatišje ispod 0,05 km/h. Ako se jaki suprotni satni vektori pri interpolaciji gotovo ponište, smjer ostaje nepoznat.
- Podatak o najjačem vjetru u prsa prikazuje se samo uz potpun status vjetra i barem dva pokrivena cijela kilometra. Temelji se na najvećoj pozitivnoj prosječnoj uzdužnoj komponenti među cijelim kilometrima. Kraća završnica ostaje u pojedinačnim dionicama.

## Privatnost i rad bez mreže

`GET /api/activities/{activity_id}/conditions` vraća sažetak i dionice uz `Cache-Control: private, no-store`. Vremenski servis prima jedno područje zaokruženo na 0,1° za cijelo trčanje i potrebne UTC datume. GPS trag, identifikator aktivnosti, puls i točno vrijeme ostaju izvan tog zahtjeva.

Satni podaci ostaju u memoriji do deset minuta za novije dane ili do 24 sata za arhivske dane. Istodobni upiti za isto područje i dan dijele dohvat. Nakon nedostupnog odgovora sljedeći mrežni pokušaj moguć je za 30 sekundi. Uvjeti se učitavaju zasebno od glavnog pregleda treninga. Promjena sheme baze nije potrebna.

## Tempo i usporedba polovica

Tempo na satu uključuje poznata stajanja s aktivnim mjeračem. Tempo u kretanju izostavlja ta stajanja. Potvrđene pauze izostavljene su iz oba izračuna. Nepotpuni trag, nepoznato vrijeme mjerača i GPS odstupanja mogu smanjiti točnost prikaza. Pokrivenost vjetra sama po sebi ne jamči pokrivenost pulsa ili vremena.

Za trčanja od najmanje 1 km polovice se određuju prema prijeđenoj udaljenosti. Usporedba zahtijeva barem 95 % pokrivenosti udaljenosti obiju polovica i odgovarajuću pokrivenost vremena kad je poznato. Usporedba pulsa dodatno traži 95 % vremena s očitanjem u svakoj polovici. Tempo je sličan ako razlika ne prelazi 10 s/km za oba tempa prije zaokruživanja. Promjena pulsa predstavlja drugu polovicu u odnosu na prvu. Uspon, zaklon i vjetar mogu se promijeniti usput.

## Provjera vlastite pretpostavke

1. U **Analizi trčanja** odaberi puls pri sličnom tempu ili tempo pri sličnom pulsu. Osnovna usporedba prikazuje sve prihvatljive izvedbe. Automatski odabir pri jednakoj pokrivenosti izvedbe daje prednost razdoblju s više potpunih prethodnih dnevnika UH, najviše tri po mjeri.
2. U **Istraži prehranu i izvedbu** odaberi 28 ili 90 dana prije odabranog datuma. Dnevnik može obuhvatiti dan prije ili dva prethodna dana, za cijeli dan ili odabrani obrok. Potrebni su potpuni potvrđeni zapisi bez procjena. Nedostajući obrok nije nula. Dani se ne preklapaju u dvodnevnoj usporedbi. Za aktivirane filtre provjerava se sličnost sna, prethodnog opterećenja, ukupne energije, temperature i vjetra ili profila rute.
3. Provjeri popis uključenih i odbijenih treninga te prvi razlog isključenja. Bez dnevnika možeš zasebno istražiti san, oporavak, napor ili uvjete. U toj se provjeri ne filtrira prema čimbeniku koji se istražuje.
4. U povijesnim parovima odabrani datum nije kandidat. Za pojedinačan par trebaju usporediva trčanja unutar sedam dana. Razlika prikazuje izvedbu nakon manjeg unosa u odnosu na veći. Prikaz razlikuje unose udaljene najmanje 5 g i 10 % prosjeka obaju unosa. To je opisni kriterij sučelja. Za isticanje obrasca potrebno je najmanje pet parova u rasponu 14 ili više dana, uz isti smjer u 80 % parova i razliku barem 3 bpm ili 5 s/km. Uključivanje nepotvrđene namjene ostavlja rezultat opisnim.
5. U **Provjeri na sljedećem trčanju** odaberi pretpostavku. Pitanje spremaš nakon potvrde. Sljedeća trčanja provjeravaju se pri otvaranju analize ili osvježavanju podataka. Rezultati i razlozi izostavljanja vidljivi su i na dan bez treninga.

Podaci za istraživanje učitavaju se na zahtjev preko `GET /api/analytics/run-evidence`. Odgovor ne sadrži trag ni nazive jela. Vanjski uvjeti ranijih treninga učitavaju se na izričit odabir, najviše osam aktivnosti po zahtjevu korisnika. Usporedba profila temelji se na prosječnom nagibu svake od četiriju jednako dugih četvrtina. Sličnost profila ne znači da je trasa ista.

## Usporedba dionica duljih trčanja

- Odaberi **Usporedi dionice duljih trčanja** u sažetku ili otvori **Istraži prehranu i izvedbu**. **Cijela trčanja** ostaju zadani odabir. **Od starta** mjeri interval od početka do duljine odabranog trčanja. **Nakon 1. km** izostavlja prvi kilometar na svim treninzima. Vlastiti raspon određuje se početkom i duljinom u metrima. Najmanja duljina je 1.000 m. Bez unosa duljine kraj je cilj odabranog treninga.
- **Izvedba na jednakoj udaljenosti** prikazuje referencu na istim dionicama prije filtara prehrane, sna i opterećenja. Drugi rezultat uz UH obuhvaća samo datume koji zadovoljavaju i odabrane filtre. Cjeloviti prosjek dužeg treninga ne koristi se umjesto nepoznate dionice.
- Trčanja su iste vrste i potvrđene namjene, osim kad izričito dopustiš nepoznatu namjenu. Cijeli zapis mora dosegnuti kraj dionice. Ne tražimo najbrži ni najpovoljniji odsječak. Za izračun je potreban pouzdan zapis najmanje 95 % udaljenosti, vremena, pulsa i visine. Razlika uspona može biti do 20 m. Zaustavljanje s aktivnim satom ulazi u tempo. Zabilježena pauza ne ulazi.
- Procjena podudarnosti trase uspoređuje istim redom između 20 i 100 jednoliko razmaknutih uzoraka. Najmanje 90 % mora biti unutar 75 m. Filtar podudarnosti provjerava svaku dionicu prema odabranom trčanju. Sličan profil provjerava prosječni nagib po četvrtini s odstupanjem do jednog postotnog boda. Podudarnost ne jamči istu podlogu ili izloženost vjetru.
- Dnevnik i oporavak pripadaju datumu izvornog trčanja. Temperatura, vjetar i promjena pulsa iz cijelog treninga ne preslikavaju se na njegovu dionicu. Usporedba vjetra za cijela trčanja provjerava i obje polovice kad su dostupne.
- Poziv `GET /api/analytics/run-sections` učitava odabrano trčanje i najviše pet prethodnih Garminovih zapisa po skupini. Prednost imaju poznata namjena, potvrđeni dnevnici prethodnog dana i noviji datumi. Prikaz navodi koliko je zapisa dostupno i koliko ih još treba obraditi. Prvi rezultat može biti privremen. Nepotpuni skup ne ističe povijesni obrazac. Raščlanjeni tragovi ostaju u memoriji poslužitelja najviše pet minuta do isteka predmemorije, do 96 zapisa. U odgovoru nema koordinata. Nakon isteka može biti potrebno ponovno dohvatiti skupinu.

## Praćenje i sinkronizacija

- Možeš pratiti do 12 pitanja o unosu UH, snu, opterećenju, temperaturi, vjetru u prsa, HRV-u, pulsu u mirovanju, naporu i promjeni pulsa između polovica. Pitanje se odnosi na puls pri sličnom tempu ili tempo pri sličnom pulsu. Za pojedinu dionicu možeš pratiti UH, san, opterećenje, HRV, puls u mirovanju ili napor. Ocjena napora odnosi se na cijeli trening. Za temperaturu i vjetar na dionici treba dodatno dopustiti dohvat uvjeta. Razlika između polovica ostaje dostupna samo za cijela trčanja. Uvjeti iz Garminova traga i vremenskog modela za pojedini par učitavaju se na zahtjev.
- `GET /api/analytics/run-followups` provjerava kasnije datume do odabranog dana, najviše 90 dana od polazišta. Odaberi **Provjeri do danas** za provjeru do današnjeg dana. Povijest se izračunava pri pregledu iz aktualne arhive. Usporedbe koje dijele isto polazište nisu međusobno neovisne. Nema obavijesti kad je aplikacija zatvorena.
- Zadana pohrana je u pregledniku. Prijašnje spremljeno pitanje ostaje dostupno. Uključi sinkronizaciju na svakom željenom uređaju koji koristi isti Studio. `GET` i `PUT /api/analytics/run-tracking` čitaju i spremaju verzionirani popis. Početno uključivanje spaja pitanja. Kasnije brisanje primjenjuje se na sve povezane uređaje pri osvježavanju. Sukob verzija zahtijeva ponovno čitanje prije izmjene.
- Postavke uz lokalnu bazu u datoteci s nastavkom `-run-tracking.json` sadrže datum, identifikator aktivnosti, pitanje i filtre. Ne sadrže GPS trag ni vrijednosti mjerenja. Datoteka se stvara pri prvom spremanju na poslužitelju. Zasebna je od sigurnosne kopije SQLite baze. Zaštita istodobnog zapisa pretpostavlja jedan proces aplikacije.

## Namjena i plan treninga

- Automatsko povezivanje traži točno jedno trčanje i jedan plan tog dana uz odstupanje od planirane udaljenosti do 10 %. Ako u arhivi nedostaje duljina, može poslužiti nedvosmislena ukupna udaljenost u naslovu. Za prepoznavanje se ne koriste ostvareni tempo i puls.
- U **Namjena i plan treninga** odaberi namjenu samo za odabranu aktivnost. **Vrati automatski** uklanja ručni odabir. `PUT /api/analytics/run-purpose` provjerava prethodnu vrijednost. Zapis je u privatnoj datoteci uz bazu s nastavkom `-run-purpose.json`. Obje datoteke postavki treba zasebno sačuvati pri preseljenju Studija. Garmin i Runna ostaju nepromijenjeni.
- `GET /api/analytics/run-structure` vraća provjerene udaljenosti blokova iz dostupnih uputa. Granice vrijede za plan. Vrijeme i ručno označene prijelaze na satu ne pretvaramo u udaljenost. Ručna namjena cijelog trčanja ne potvrđuje raspored njegovih blokova.

## Tijek trčanja

- Odaberi 1, 2 ili 5 km ili **Po planu**. `GET /api/analytics/run-progression` koristi iste ranije datume za sve pune dionice. Za svaku mjeru prikazuje se medijan samo ako je ona dostupna za sve te datume. Ako trening ne doseže završnicu ili zadnju četvrtinu, za taj dio može nedostajati usporedba. Ostatak kraći od 200 m ne koristi se za zaključke.
- Zadana usporedba po udaljenosti upozorava na drukčiji zadatak u planu. **Isključi različite blokove plana** uklanja trčanja s poznatim sukobom uloga. Nepoznate uloge ostaju označene. Dodatno su dostupni filtri trase i profila. Vjetar se uključuje zasebno uz iste granice privatnosti kao za analizu rute.
- Za prvo odstupanje trebaju najmanje tri ranija datuma, dovršen odabir potvrđenih namjena i dvije uzastopne pune dionice bez poznatog sukoba uloga. Viši puls znači barem 3 bpm više uz oba tempa unutar 10 s/km. Usporavanje traži barem 5 s/km sporiji tempo na satu i u kretanju uz razliku pulsa do 5 bpm. To su pragovi prikaza. Sami ne objašnjavaju zašto se rezultat promijenio.
- **Istraži i prati dionicu** prenosi granice zaokružene prema unutra na cijele metre, razdoblje, odabir pulsa ili tempa i filtre trase, profila i namjene. Istraživanje razmatra samo taj raspon i isključuje poznate sukobe uloga na njemu. Filtri prehrane mogu dodatno smanjiti uzorak.
- Spremljena provjera za točno određenu dionicu od najmanje 1 km učitava do pet kasnijih odgovarajućih aktivnosti u prvoj skupini pri otvaranju ili osvježavanju analize. Ostale se učitavaju iz povijesti. Bez potvrđene namjene oba trčanja praćenje ne donosi zaključak. Nepotvrđene uloge blokova dopuštaju samo opisnu usporedbu. Zaustavljanja s uključenim satom provjeravaju se i prema tempu u kretanju.

## Zaključak, prijelazi i usporedba završnice

- Nakon odabira trčanja Analiza neovisno učitava Garminove intervale. Za prikaz stvarnih prijelaza provjerava identitet, redoslijed, vremenski kontinuitet, ukupnu udaljenost i trajanje. Za pripisivanje cilja trebaju odgovarati svi blokovi plana, uključujući duljine unutar 20 m ili 5 % (uzima se veća tolerancija). Prag od 5 s/km opisuje odstupanje od zadanog tempa u prikazu.
- Za poznatu namjenu i najmanje 10 km alat odabire do 6 km završnog bloka do zadnjeg punog kilometra, odnosno zadnjih 5 punih kilometara bez rasporeda. Usporedba treba barem 1 km, potvrđenu ulogu, jednaku namjenu i razlike do 10 s/km za aktivni tempo i tempo u kretanju. Prikazuje se jedan raniji par iz obrađenog dijela 90 dana. Ista udaljenost ne jamči istu rutu. Ostale parove provjeri u istraživanju.
- Posebno je označena usporedba cijelih trčanja. Možeš ograničiti sažetak na potvrđene namjene i pregledati prethodnih 90 dana bez promjene datuma. Ručna oznaka namjene ne mijenja Garmin, Runna upute ni granice blokova. Promjenu možeš poništiti.
- Za praćenje temperature i vjetra na dionici potrebno je izričito dopuštenje uz pitanje. Pri otvaranju ili osvježavanju obrađuje se početna dionica i do pet usporedbi po skupini. Open-Meteo prima datum i područje zaokruženo na 0,1° bez GPS traga. Uvjeti su modelirani. Za svaki pokazatelj zasebno treba pokriti najmanje 95 % udaljenosti dionice. Nedostatno pokriće ne nadomještamo prosjekom cijelog treninga.
- Razlika unosa prema širem dnevnom medijanu ne objašnjava promjenu pulsa. Za usporedbu UH između dviju završnica trebaju potpuni potvrđeni zapisi bez procjena za dan prije svakog trčanja.

## Ponavljanja i oporavak

- Analiza čita stvarne Garminove intervale i raspored koraka. Provjerava redoslijed i sve uloge, uključujući zagrijavanje i rastrčavanje. Uspoređuje mjerene sekunde za vremenske zadatke i metre za udaljenosti. Tolerancija povezivanja iznosi 5 % (najmanje 2 s ili 5 m), odnosno 10 % za uvod i rastrčavanje. Odmor bez prijeđene udaljenosti nema tempo.
- Kod potvrđenog rasporeda uspoređuju se prvo i posljednje ponavljanje istog trajanja ili duljine i cilja. Aktivna sporija dionica ostaje radni zadatak. Granice usporedbe su 10 s/km za sličan tempo i 5 bpm za sličan puls. Za isticanje razlike treba 3 bpm ili 5 s/km. Ocjena odstupanja od cilja ima zasebnu toleranciju ±5 s/km.
- Promjena pulsa tijekom odmora računa se iz medijana prvih i zadnjih 8 sekundi. Zahtijeva najmanje dva očitanja po rubu i 20 s trajanja. Pozitivan pad znači da je puls na kraju bio niži. To nije standardizirani medicinski test.
- Usporedba ranijih serija dohvaća do četiri ranija intervalna treninga istog podtipa po zahtjevu, unutar 90 dana. Jednak raspored znači jednak slijed rada i odmora, jedinice, ciljeve i trajanja ili duljine bez uvoda i rastrčavanja. Uspoređuje se isto redno mjesto u seriji. Dostupni UH odnose se na prethodni potvrđeni dan s potpunim zbrojem bez procjena. Usporedba ne dokazuje uzrok.
- Na uređaju se može pratiti jedno odabrano ponavljanje. Provjera se pokreće pri otvaranju kasnije serije potvrđenih intervala do 90 dana. Ne pokreće se u pozadini. To je odvojeno od dvanaest pitanja za cijele treninge ili dionice od 1 km naviše.

## Razlike uzoraka i postavke

- Pri završnici se uz najnoviji usporedivi par prikazuju drugi prihvaćeni parovi. Širi medijan uključuje i druge uloge blokova ili drukčiji tempo na istom rasponu. Razlika smjera je upozorenje o odabiru uzorka. Završnica, graf i proizvoljna dionica mogu imati različite krajnje udaljenosti pa svaki prikaz otvara vlastiti popis nepotvrđenih namjena.
- Istodobni zahtjevi za isti trag dijele obradu. Za trajanja predmemorije traga čuva se do 12 potpunih procjena za različite vremenske prozore dionica. Napredak i preostali zapisi prikazani su u grafu. Neuspjeli, nepotpuni, zastarjeli i nepodudarni zapisi razlikuju se od odsutnosti zasebnih blokova.
- Izvoz stvara privatnu JSON datoteku s ručnim namjenama i pitanjima vidljivima u pregledniku te praćenim ponavljanjem. Kopija je zasebna od baze. Uvoz traži pregled i potvrdu privole. Pitanja se spajaju do ukupno 12, postojeće ručne namjene i postojeće praćeno ponavljanje imaju prednost. Izostavljaju se aktivnosti kojih nema u arhivi pri obnovi namjena. Sinkronizacija uređaja ne uključuje se uvozom. Spremanja u preglednik i u datoteke poslužitelja nisu jedna transakcija. Ako dio obnove ne uspije, uvoz se može ponoviti.

## Tijek serije i aktivni oporavak

- Uspoređuju se medijani jednako velikih početnih i završnih skupina istog zadatka. Kod neparnog broja izostavlja se srednje ponavljanje iz tih medijana. Sva ponavljanja ulaze u provjeru cilja. Jedan izlazak iz raspona razlikuje se od dva ili više uzastopnih odstupanja istog smjera unutar istog zadatka. Odstupanje u sekundama koristi stvarnu duljinu. Niz odstupanja sam po sebi ne utvrđuje razlog.
- Prijelaz zahtijeva tri susjedna zadatka s ciljem tempa. Prvi i treći moraju biti jednaki, srednji sporiji prema planu, bez umetnute pauze. Prikaz povezuje stvarni tempo srednjeg zadatka s idućim brzim. Rubni puls koristi medijan prvih ili zadnjih osam sekundi, najmanje dvije različite vremenske oznake i 20 s trajanja. Desni rub je isključen. Položaj u treningu može utjecati na razlike među skupinama.
- Povijest jednakih rasporeda uspoređuje istu poziciju, najviše jedan trening po ranijem datumu. Svaka mjera ima svoj uzorak, medijan i raspon. Prebacivanje UH na dva dana zahtijeva oba potvrđena dnevnika s potpunim zbrojem bez procjena. San, HRV i prethodno opterećenje izostavljaju se ako je izvor označen kao zadržan. Uspon, temperatura i čeoni vjetar odnose se na cijeli trening. Vrijeme se učitava na zahtjev za najviše pet treninga po koraku.

## Dostupnost i obnova

- Ako usporedba potraje dulje od 650 ms, preglednik može prikazati prve četiri dionice odabranog trčanja. Privremeni zahtjev ne pokreće dohvat starijih tragova izvan predmemorije ni provjeru vjetra i ne određuje prvo odstupanje. Trajanja obuhvaćaju pripremu izvora s vremenom i zaseban izračun dionica na poslužitelju. Ne mjere ukupan put od klika do prikaza.
- Praćenje prikazuje ishod i vrijeme provjere u trenutačnom prikazu te omogućuje ponavljanje. Provjera pri otvaranju ne radi dok je aplikacija zatvorena.
- Uz uspješnu kopiju arhive poslužitelj sprema datoteku istog osnovnog imena s nastavkom .run-settings.json kada postoje ručne namjene ili sinkronizirana pitanja. Ako su postavke oštećene, kopija baze ostaje valjana uz upozorenje. Za pitanja koja su samo na uređaju i praćeno ponavljanje potreban je ručni izvoz iz preglednika. Prije obnove pregled sadrži razlike i postojeće vrijednosti koje će se zadržati.

## Puls u ponavljanju i usporedivi prijelazi

- U prikazu pulsa na 30 i 60 s koristi se medijan u prethodnih šest sekundi bez desnog ruba. Potrebna su barem dva različita vremena očitanja međusobno udaljena najmanje jednu sekundu i barem jedno u posljednje tri sekunde. Oznaka mora stati u trajanje dionice i snimljeni vremenski raspon. Razlika krajnjih vremena prema trajanju smije biti od −2 do +1 s zbog granica Garminovih uzoraka. Veće razlike, uključujući moguće stanke, isključuju ta očitanja. Ostali rubni medijani i dalje obuhvaćaju osam sekundi.
- Aktivni oporavak grupira prijelaze prema oba zadatka. U svakoj grupi vidi se redoslijed i broj ranih, srednjih i kasnih prijelaza. Razlike medijana između bržeg i ciljanog oporavka prikazuju se kad obje skupine imaju sva očitanja za tu oznaku. Nisu procjena uzročnosti.
- Nakon dohvata jednakih ranijih serija ista pozicija znači jednake redne brojeve lakšeg i idućeg brzog dijela. Za svaki prethodni datum koristi se najviše jedna serija. Medijani početnog pulsa, pulsa na 30 i 60 s i tempa odvojeni su prema odstupanju prethodnog lakšeg dijela. Svaka vrijednost ima vlastiti broj mjerenja.
- Procjena uspona i vjetra pokreće se samo na zahtjev. Vremenski dijelovi GPS traga režu se na granicama sa sata. Uspon se zbraja razmjerno preklapanju, a čeoni vjetar ponderira prijeđenom udaljenošću. Koristi se postojeća procjena smjera i povijesnog vjetra na zaokruženom području. Najmanja duljina je 100 m, najmanje pet dijelova traga od najviše 15 s, odstupanje obuhvaćenog trajanja i udaljenosti od zapisa najviše 10 %, a svaka mjera zasebno mora obuhvatiti barem 90 % tako izmjerene duljine. Izostanak nije nulta vrijednost. Vjetar je modelirana procjena, a uspon ovisi o razlučivosti visinskih podataka.

## Obnova izvora i postavki

- Za ponovni dohvat plana ili vremenskog zapisa pulsa koristi se zaglavlje X-Run-Snapshot i parametar source na postojećoj ruti run-review. U memoriji se čuva najviše 48 prikaza do 15 minuta, s granicama i vrijednostima ponavljanja te vremenima i pulsovima, bez koordinata i dnevnika. Isti prikaz veže se uz oznaku, datum, tip, namjenu, duljinu i trajanje treninga. Kod isteka ili promjene identiteta poslužitelj vraća 409, a prikaz nudi novo učitavanje treninga. Neuspješan dohvat ne zamjenjuje postojeću seriju.
- Za potvrđene intervale preskače se priprema plana dužine. Raniji rasporedi provjeravaju se s najviše dva radnika. Za različit raspored ne dohvaća se detaljni puls. Trajanja plana i pulsa opisuju poslužiteljsku obradu izvora, a mogu uključivati predmemoriju.
- Obnova zasebno prati pitanja, lokalno praćenje i ručne namjene. U istom otvorenom pregledu može se ponoviti samo neuspjele korake. Nakon zatvaranja ili ponovnog uvoza spajanje i provjera postojećih vrijednosti i dalje sprečavaju udvostručavanje zapisa.

## Zajednički zaključak za intervale

- Ako postoji više vrsta prijelaza, sažetak koristi najčešći jednak par lakše i brze dionice. Duljina ili trajanje, jedinica i cilj moraju odgovarati za oba dijela. Tolerancija tempa je ±5 s/km. Bez potvrđenog plana nema ocjene cilja. U zasebnim serijama ostaju detalji drugih zadataka.
- Uspoređuju se medijani pulsa na početku te nakon 30 i 60 s sljedeće brze dionice. Za razliku po redoslijedu trebaju po dva prijelaza u svakoj polovici. Kod neparnog broja srednji se izostavlja. Ako za neku točku nedostaje mjerenje u skupini, za tu točku nema razlike. Promjena u prvoj minuti računa se zasebno kao medijan razlika 60 s minus početak unutar istih dionica s oba očitanja.
- Za UH se uzima prethodni dan ili zbroj prethodna dva dana. Usporedba za isti redni broj i isti raspored uključuje najviše jedan potpuni zapis po ranijem datumu s potvrđenim unosom, tempom i svim trima mjerenjima pulsa. Odabrani dan ne ulazi u medijan. Potrebna su tri datuma za medijan i najmanje tri po skupini za niži, srednji i viši unos. Jednake vrijednosti na granicama ostaju zajedno. To su opisne usporedbe, bez procjene uzročnosti.
- Pokrivenost pulsa procjenjuje se unijom prozora ±2,5 s oko očitanja unutar dionice ako se trajanja razlikuju najviše dvije sekunde. Duljina i trajanje traga uspoređuju se sa zapisom sata, a visina i smjer vjetra s obuhvaćenom duljinom. Prikaz je ograničen na 100 %. Vrijednosti uspona i vjetra traže valjan trag i barem 90 % pokrivenosti odgovarajuće mjere. Pokrivenost ne jamči točnost procjene.
- Neuspjeh izvora prikazuje dostupni razlog. Poznatu odgodu od 1 do 86.400 sekundi treba pričekati prije ručnog nastavka. Nema periodičkih zahtjeva. Obnovljeni plan omogućuje nastavak provjere odabranog para. Povijest može ponovno koristiti provjereni prikaz trenutačne serije. Brzi pregled koristi samo već dostupnu dopunu plana. Vremena obrade odabranog traga, povijesti i vremena na ruti mogu uključivati predmemoriju.

## Isti prijelaz kroz više treninga

- Za odabrani zadatak uspoređuje se isti redni broj lakše i sljedeće brze dionice isključivo u jednakom rasporedu. Lakši dio jednom treba biti brži od cilja za više od 5 s/km, a drugi put unutar ±5 s/km. Obje sljedeće brze dionice moraju biti unutar cilja i međusobno udaljene najviše 5 s/km. Traže se mjerenja na početku, 30 s i, za odabranu dionicu od barem minute, 60 s.
- Svaki raniji datum pridonosi najviše jednom po položaju. Razlika uvijek znači vrijednost nakon bržeg oporavka umanjenu za onu nakon ciljanog oporavka. Prvo se uzima medijan po položaju, zatim medijan tih razlika za istu kontrolnu točku. Parovi mogu dijeliti treninge pa nisu neovisni. Usporedba ne dokazuje uzrok.
- Odabir zadatka povezuje zaključak i graf. Kod dionica od 30 do manje od 60 s usporedba UH zasebno zahtijeva početak i 30 s. Kraće dionice ostaju bez te usporedbe. Za dulje se nedostajući puls na 60 s ne zamjenjuje onim na 30 s. Brojevi dostupnih datuma razlikuju raspored, unos i mjerenja. Prečac za dopunu ranijeg dnevnika pojavljuje se samo za usporedivo ponavljanje s potrebnim mjerenjima.
- Obnova ranijeg plana ili pulsa povezuje X-Run-Snapshot i X-Prior-Snapshot sa svakim od dvaju treninga. Poslužitelj provjerava namjenu, redoslijed datuma i identitet zapisa, a za puls i jednakost rasporeda. Neuspješan pokušaj ostavlja ostale rezultate. Ako raniji blokovi nisu stigli, zasebno se može ponoviti dohvat te serije.
- Kod trčanja kraćih od 10 km prvi prikaz bez vjetra traži najviše dva nova traga iz prvog paketa. Već dostupni tragovi ostaju uključeni. Korisnik po želji nastavlja isti paket do pet treninga i zatim ostale pakete. Tijekom nastavka zadržava se graf, dok promjena filtra pokreće novi izračun.

## Dotadašnji napor, usporedivost i dostupnost traga

- Za ponavljanje s rednim brojem N zbrajaju se prethodna ponavljanja do N−1. Zagrijavanje, rastrčavanje i odabrano ponavljanje ne ulaze u zbroj. Lakše dionice prepoznate između istih brzih zadataka prikazuju se kao aktivni oporavak. Odmori sa sata zbrajaju se zasebno. Ostale prethodne radne dionice daju ukupnu udaljenost i trajanje, tempo iz omjera zbrojeva i medijan njihovih prosječnih pulsova samo ako su svi dostupni. To je opis obavljenog rada, bez procjene fiziološkog umora.
- Zaključak prikazuje kontekst prije prvog ponavljanja iz izdvojenog niza usporavanja ili prije posljednjeg brzog prijelaza odabranog tipa. U pojedinom uspoređenom prijelazu razlika pulsa je i dalje usmjerena od bržeg oporavka prema ciljanom, a usporedba dotadašnjeg rada označena je kao sada prema ranije.
- Izbor zajedničkih 30 s dostupan je i za dulju dionicu. Oba treninga moraju trajati barem do odabrane točke i imati potrebna očitanja. Odvojeno se ponovno izračunavaju parovi prijelaza i datumi za UH. Izbor od 60 s dodatno traži i 30 s. Vrijednost na 30 s nikad ne predstavlja onu na 60 s. Kontrolne točke se ne spajaju u isti medijan.
- Odjeljak „Provjeri prijelaze” prikazuje svako mjesto u odabranom tipu prijelaza, ranije datume, prepreke i usporedive parove. Više zapreka može vrijediti istodobno. Moguće je otvoriti pojedinosti ranijeg prijelaza kad je potvrđen i dostupan. Kod različitog plana nema dodatnog dohvata pulsa.
- „Učitavanje i dostupnost tragova” razlikuje prvi prikaz, ažuriranje grafa, pet dostupnih tragova i sve tragove. Zbrajaju se trajanja uspješnih zahtjeva iste usporedbe do ažuriranja sučelja, bez korisnikova vremena između klikova. Medijani posljednjih 40 usporedbi na stranici nemaju oznake aktivnosti, datume ni mjerenja treninga i nestaju osvježavanjem stranice. Ograničenja su broj prikaza s odgovorom 429 na dohvat traga. Ponovna uporaba odnosi se na pripremljene tragove u memoriji poslužitelja.
- Za izgubljen klik miša pri skoku unutarnjeg prikaza prati se položaj pokazivača. Samo ako je gumb ili naslov i dalje na istom mjestu nakon povrata pomaka, odabir se dovršava. Povlačenje, promjena stranice, kotačić, gubitak fokusa i otkazivanje prekidaju provjeru. Dodir i tipkovnica ostaju izvorni događaji.

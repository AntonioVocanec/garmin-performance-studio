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
5. U **Provjeri na sljedećem trčanju** odaberi pretpostavku. U preglednik se na zahtjev sprema jedan identifikator aktivnosti s datumom, pitanje i postavke usporedbe. Nakon sljedećeg odgovarajućeg trčanja otvori isti odjeljak u tom pregledniku. Spremljeni odabir možeš ukloniti. Ni dva podudarna rezultata ne potvrđuju uzrok.

Podaci za istraživanje učitavaju se na zahtjev preko `GET /api/analytics/run-evidence`. Odgovor ne sadrži trag ni nazive jela. Vanjski uvjeti ranijih treninga učitavaju se na izričit odabir, najviše osam aktivnosti po zahtjevu korisnika. Usporedba profila temelji se na prosječnom nagibu svake od četiriju jednako dugih četvrtina. Sličnost profila ne znači da je trasa ista.

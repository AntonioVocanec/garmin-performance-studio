# Pregled V1 · popis popravaka i sljedećih provjera

**Presjek 13. prosinca 2026. nakon druge aktivacije** · [revizija koristi i dokazi](PREGLED_V1_REVIZIJA.md) · [tehnička referenca](PREGLED_V1.md) · [aktivna verzija](releases/GPS-20261213-overview-v1-02/ACTIVATION.md)

U provjerenim tokovima nema otvorenog potvrđenog kvara koji blokira rad ili ugrožava spremljene zapise. Prvi sljedeći zahvat predlažem na sažetku dana. Treba jasno razlikovati završen trening, dnevne podatke koji još stižu i trenutak zadnjeg očitanja sata. Za svaku stavku ispod navedeno je kako potvrditi rezultat. Prioriteti su preporuka na temelju ove revizije.

## Dovršeno u V1

- [x] **01** Stvarni puls i stres u Tijeku dana uz Body Battery, stvarno vrijeme i praznine u uzorcima.
- [x] **02** Lokalna povijest revizija i ručnih odluka. Potvrda, poništavanje i provjera nakon promjene plana.
- [x] **03** Djelomičan dnevnik i odvojena ocjena aktivnosti uz čuvanje ostalih polja, nule i dugih bilješki. Zaštita od istodobnog prepisivanja.
- [x] **04** Tri vremenska prozora kalendara s točnim granicama i brzim pregledom dana.
- [x] **05** Više sportova i aktivnosti uz jedinstveni identitet, odvojen zbroj kilometara trčanja i ukupnog trajanja.
- [x] **06** Uklonjen proizvoljni referentni pojas Body Battery.
- [x] **07** Povijest do 90 dana, stvarna pokrivenost i ručna dopuna kad je dostupna.
- [x] **08** Prognoza do T+7, probni sat i neovisno stanje kad prognoza izostane.
- [x] **09** Jasno označene zone za trčanje, dan i sedam dana.
- [x] **10** Lokalni mobilni i računalni raspored, skrivanje, sklapanje, promjena poretka, reset, privremeno otvaranje i rad bez trajne pohrane.
- [x] **11** Početni prikaz V1 i očuvane ranije adrese. Aktivacija, provjera prethodno otvorenih kartica, sigurnosna kopija i Git.
- [x] **12** Izvještaj o izvedbi iz Runne više se ne broji kao dodatni plan u provjerenim formatima. Za cilj se ne preuzimaju izmjereno vrijeme ni udaljenost.
- [x] **13** Provjera veze i dnevnik dostupni su istodobno.
- [x] **14** Tri različita zadnja vremena uzoraka pri otvaranju grafa i zajedničko vrijeme nakon ručnog odabira.
- [x] **15** Provedeno svih 15 scenarija u tri preglednička pogona i ponovni prolaz korisničkih zadataka u aktivnoj verziji.

## P2 · prvo jasnije informacije i pouzdanost

### P2.1 · prikaz obavljenog treninga tijekom osvježavanja

- [ ] **Tekst uz završeni plan.** U [V1Summary.svelte](frontend/src/overview/V1Summary.svelte) naslov može već prikazivati otrčanu udaljenost, a sljedeća rečenica i dalje glasi „U planu je…”. Koristiti izričaj „Odrađeno prema planu” samo kad to potvrđuje usporedba. Za kraći trening navesti razliku. Za promjenu plana zadržati poziv na pregled veze.
- [ ] **Učitavanje i nepotpunost.** Dok još pristižu podaci, prikazati „Učitavam dnevne aktivnosti” kad je nastavak dohvata u tijeku. Sačuvati poruku o nepotpunom izvoru ako se ne može dovršiti. Ne zamijeniti zbroj svih trčanja iznosom pojedinačnog treninga.
- [ ] **Provjera prihvata.** Pokriti slučajeve s jednim i više planova, dva trčanja, kraćom izvedbom, nepotpunim Garminom, izostankom plana te potvrđenom i izmijenjenom vezom. Simulirati oba redoslijeda dolaska odgovora. Za isti datum sažetak i plan moraju ostati razumljivi i prije i poslije završetka dohvata.

### P2.2 · odvojiti vrijeme dohvata, vrijeme uzorka i pokrivenost

- [ ] Uz trenutak preuzimanja u sažetku rabiti kratku oznaku „Dohvat izvora”. U detalju pokazatelja zadržati „Zadnje mjerenje”. Omogućiti izravan put do izvora s nepotpunim odgovorom.
- [ ] Objasniti razliku između aktivne potrošnje iz dnevnog sažetka i kalorija pojedinačne aktivnosti. Kod starijeg dnevnog zapisa ne zbrajati vrijednosti iz dvaju izvora. Nula izmjerena u starijem trenutku mora ostati prepoznatljiva kao takva.
- [ ] **Provjera prihvata.** Reproducirati dan s novijim treningom i starijim dnevnim mjerenjima, svjež odgovor sa starim uzorkom, djelomičnu obradu i zatim potpun izvor. U kompaktnom i standardnom profilu korisnik može utvrditi zašto su dvije satnice ili dvije vrijednosti različite.

### P2.3 · provjera na uređajima i pristupačnost

- [ ] Na fizičkom iPhoneu u Safariju te Androidu u Chromeu isprobati pomak preko grafa, otvaranje dnevnika uz tipkovnicu, odustajanje, povratak iz analize i promjenu orijentacije. Ponoviti u instaliranoj PWA.
- [ ] Proći tabulatorom kroz sažetak, kalendar, prikaz dana, uređivanje i povratak. Testirati povećanje teksta na 200 %, smanjene animacije, VoiceOver ili TalkBack i barem jedan računalni čitač zaslona.
- [ ] **Provjera prihvata.** Fokus je vidljiv iznad donje trake i vraća se na okidač. Svi nazivi i stanja potvrde, praznine i vrijednosti grafa imaju razumljiv tekst. Radnja je moguća bez prepoznavanja boje ili preciznog povlačenja.

### P2.4 · promjena datuma, prekid mreže i istodobni upis

- [ ] U izoliranim testovima izmiješati redoslijed odgovora za D, D−1 i D+1 za kalendar, arhivu, prognozu, dnevnik, temperaturu i povijest. Otvoriti skicu oko zagrebačke ponoći, pri oba prijelaza sata i na prijelazu godine. Uključiti prijestupni dan i san koji počinje prethodne večeri.
- [ ] Simulirati istek nastavka 410, ograničenje 429 uz odgodu i 503 pri prognozi. Prekinuti vezu prije slanja te odmah nakon potvrđenog spremanja odluke. Ponoviti radnju, ponovno otvoriti stranicu i provjeriti verziju i eventualnu dvostruku odluku.
- [ ] **Provjera prihvata.** Nema prebacivanja teksta na drugi dan ni pogrešnog potvrđivanja veze. Korisnik jasno vidi što se može ponoviti. Sučelje odgovara zadnjem prihvaćenom zapisu, a dostupne kartice i dalje rade. Provesti na zasebnoj bazi.

### P2.5 · uvoz kalendara i moguće nove vrste izvještaja

- [ ] Pratiti promjenu strukture Runna opisa. Ako se pojavi novi oblik, spremiti sintetički test bez privatnog URL-a ili naziva korisničke aktivnosti. Posebno provjeriti dva stvarna treninga sa sličnim naslovom, dva izvještaja uz jedan plan, promjenu jezika, otkazivanje i ponovno slanje.
- [ ] Provjeriti planski cilj kod proturječnih oznaka naslova, plan samo s trajanjem i prijelaz iz nepotpune arhive u potpuni raspored. Provjeriti i staru predmemoriju s `plan7d` i `plan14d`.
- [ ] **Provjera prihvata.** Odvojeni legitimni termini ostaju zasebni. Izvještaj ne stvara dodatni cilj. Nejasno podudaranje ne prenosi staru ručnu odluku. Ponovljena obrada istog sadržaja ne stvara novu reviziju ili duplikat veze.

## P3 · smanjenje ponavljanja i održavanje

| ID | Otvoreni posao | Kada je gotov |
|---|---|---|
| P3.1 | Smanjiti dva reda datuma i zaglavlje na malom zaslonu. | Na 320 i 390 px ostaju dostupni izvorni birač, strelice, Danas, osvježavanje i postavke. Vidljiv je veći dio sadržaja bez pomicanja. |
| P3.2 | Izostaviti prazne filtre kad nema korisnih događaja za odabir. | Dan samo sa snom ili jednim treningom ima čitljiv popis. Dodavanje događaja vraća odgovarajući filtar bez gubitka odabira. |
| P3.3 | Usporediti kompaktne ciljeve s punim prstenima i trakama. | Odabran prikaz ima jasno očitanje iznosa, cilja, ostatka, prekoračenja i nepoznatog cilja i bez boje. Odluka o uklanjanju tek nakon pokusa. |
| P3.4 | Objasniti ACWR, dnevni RPE i RPE treninga. | Svaka kratica ima kratak opis, period i odredište za dodatne informacije. Ocjena jasno navodi koji zapis mijenja. |
| P3.5 | Popisati starije detalje koji se ponavljaju i provjeriti potrebu za A/B/C. | Za svaku funkciju postoji potvrđeno novo odredište i provjera stare izravne adrese. Bez te provjere ostaje dostupna. |
| P3.6 | Izmjeriti vrijeme prve uporabive kartice, kalendara i otvaranja dijaloga. Provjeriti velike izlazne pakete i učinak gornjih kartica na učitavanje. | Zasebno prikazati hladan i ponovljeni ulazak, barem deset ponavljanja po profilu, medijan i spori kraj raspodjele, broj zahtjeva i prenesene bajtove. Usporediti uz jednake podatke. |
| P3.7 | Pojačati provjeru baze i rubnih vrijednosti. | Za san, HRV i puls obuhvatiti 6 i 7 dana, ponovljeni datum, točno na kvartilu, izvan kvartila, nulu i odsutno mjerenje. |
| P3.8 | Učiniti ponovljive provjere preglednika i izolaciju testova dijelom redovitog rada. | Konfiguracija podržava tri pogona, zasebne baze za testove koji dijele zapis i neovisne korisničke profile. Ponoviti širi skup bez utjecaja redoslijeda testova. |
| P3.9 | Provjeriti upozorenja TestClienta i životni vijek simuliranog HTTP odgovora 429. | Upozorenja nestaju jer su ovisnost i zatvaranje odgovora provjereni. Testovi stvarnog rukovanja ograničenjem i dalje prolaze. |
| P3.10 | Odrediti koliko starih paketa zadržavati nakon više izdanja. | Popisati potrebne verzije prema manifestima, PWA predmemoriji i otvorenim karticama. Prije eventualnog uklanjanja provjeriti povrat i ponovno otvaranje modula. Ovom aktivacijom starije datoteke su sačuvane. |

## Značajke s malom ili nepotvrđenom koristi

- Ilustracija krajolika ima vizualnu ulogu. Nije pokazatelj kvalitete treninga ili oporavka.
- Zasebna potvrda očitog automatskog podudaranja nema dodatnu korist. Korisno je zadržati mogućnost ispravka i poništavanja.
- Ista poruka u naslovu i podnaslovu, neaktivni filtri i višestruka vizualizacija istog postotka troše prostor. Najprije ispitati u kompaktnom prikazu.
- Graf bez vremenskih uzoraka i obrok bez stvarnog sata konzumacije ne omogućuju vremensku usporedbu. U takvim slučajevima prednost imaju opis izvora i dostupni događaji.

## Što ostaje izvan ove nadogradnje

Prehrana ostaje zaseban tab. V2.4 se ne uvodi. Laboratorij ostaje za nalaze i EKG. Trening & Load zadržava dubinsku analizu. Ručno spajanje više snimki u jedan plan, usklađivanje rasporeda između uređaja i referentni pojas Body Battery prema satu dana traže posebnu odluku o obuhvatu i izvorima.

Za idući prolaz preporučujem redom P2.1 i P2.2, zatim provjeru razumljivosti na uređajima iz P2.3. Za P2.4 i P2.5 dodavati testne slučajeve usporedno. Ponoviti scenarije 08, 09, 12, 14 i 15 nakon svake izmjene, a svih 15 prije sljedeće aktivacije.

# Pregled V1.4 · jedna dnevna kartica

## 16. prosinca 2026. · objedinjeni pregled

[Produkcijska aktivacija](releases/GPS-20261216-overview-v14-01/ACTIVATION.md) · [Korisnička revizija](PREGLED_V1_REVIZIJA.md)

[Pregled](frontend/src/overview/OverviewV1.svelte) povezuje sažetak i do sedam dodatnih odjeljaka. [Sklopljeni redci](frontend/src/overview/SectionLine.svelte) prikazuju plan, tjedne kilometre, aktivnosti, korake i procijenjeni gubitak znojem, mjerenja, prognozu i status opterećenja. Za buduće dane prikazuju se samo primjenjivi odjeljci.

Novi profil počinje sa sažetkom i četirima pokazateljima. Spremljeni odabir otvorenih odjeljaka, redoslijed i postavke za mobilni i stolni prikaz ostaju sačuvani. Gumb **Sažmi** vraća vidljivi sažetak i sklapa ostale odjeljke. **Proširi sve** otvara sve vidljive odjeljke. Raspored s izmjerenim visinama i dalje vrijedi za prošireni prikaz na računalu.

Sljedeći odjeljci opisuju povijest ranijih izdanja.

## Raspored kartica na računalu · 15. prosinca 2026.

[Produkcijska aktivacija](releases/GPS-20261215-overview-layout-01/ACTIVATION.md) · [Korisnička revizija](PREGLED_V1_REVIZIJA.md)

[Pregled](frontend/src/overview/OverviewV1.svelte) od širine 1000 px koristi [izmjerene visine kartica](frontend/src/overview/desktopLayout.ts) za završni niz Tijek dana, Aktivnost i ciljevi, Mjerenja dana, Vremenska prognoza i Trenažno opterećenje. Kad je svih pet otvoreno u tom redoslijedu, Tijek zauzima dva, tri ili četiri retka.

- Na kraćem danu Prognoza i Opterećenje dijele posljednji red.
- Kad Prognoza bolje popunjava prostor uz Tijek, Opterećenje dobiva vlastiti red. Na dovoljno širokoj kartici status i pokazatelji opterećenja stoje lijevo, a sedmodnevno trčanje i poveznice desno.
- Sve četiri kartice mogu ostati desno kad ih Tijek pokriva visinom. Mala tolerancija na granicama sprječava stalne promjene rasporeda.

`ResizeObserver` prati stvarne veličine. Visine mogućih desnih kartica uspoređuju se na istoj širini. Skriveni, sklopljeni i prilagođeni završni nizovi koriste redovito uparivanje. Ispod 1000 px i dalje se koristi mobilni profil u jednom stupcu.

## V1.3.3.1 · Ispravci za 14. prosinca 2026.

[Aktivacija i rezultati](releases/GPS-20261214-overview-v1331-01/ACTIVATION.md) · [Revizija](PREGLED_V1_REVIZIJA.md) · [Otvorene provjere](PREGLED_V1_TODO.md)

### Kako se povezuju Runna i Garmin

[Obrada izvještaja](studio_analytics/overview_runna.py) izdvaja izmjerenu udaljenost i trajanje iz zaglavlja sažetka. [Tjedni prikaz](studio_analytics/overview_week.py) uspoređuje ih samo uz jednoznačan naslov za isti dan i potpun raspored i aktivnosti. Početak mora biti isti do sekunde u lokalnom vremenu Zagreba, udaljenost unutar 5 m i trajanje unutar jedne sekunde zbog preciznosti zapisa. Kod ponovljenog sata traži se vremenska zona. Dvosmislene podudarnosti izvještaja ne dobivaju prednost. Izvan te provjere ostaje postojeće pravilo za jednoznačne udaljenosti.

Plan i tjedan prikazuju osnovu povezivanja (`link.basis` ima vrijednost `report` za potvrdu iz izvještaja). Automatska veza računa se pri čitanju. Ručna odluka i poništavanje zadržavaju prednost. Planirani kilometri ostaju zaseban podatak, pa je moguće povezati trčanje i kad usporedba s ciljem nije moguća.

### Podaci tijekom dana

- Prvi prikaz može se dovršiti čim su osnovni izvori spremni. Dodatni izvor detaljnog Body Batteryja dohvaća se i dalje. Kod nedostupnog izvora u Tijeku dana piše odakle dolaze prikazani uzorci.
- [Obrada mjerenja](server.py) isključuje neuspjela čitanja i daje prednost svježem nizu kad je drugi zastario. [Lokalna usporedba](frontend/src/overview/battery133.ts) koristi ispravljeno vrijeme buđenja (`wakeAt`) iz povijesti ako postoji.
- [Arhiva](studio_analytics/health.py) štiti očitanja od budućeg vremena dohvata i dopušta popravak takvih zapisa pri valjanom osvježavanju.
- [Ritam sažetka](frontend/src/overview/RhythmReview.svelte) odmah prikazuje spremljenu ocjenu i pauzu. Provjerava dan i profil i nakon spremanja te ponovno pri povratku na karticu.

---

## V1.3.3 · arhiva i svakodnevno korištenje

**14. prosinca 2026.** · [Aktivacija](releases/GPS-20261214-overview-v133-01/ACTIVATION.md) · [Korisnička revizija](PREGLED_V1_REVIZIJA.md) · [Preostalo](PREGLED_V1_TODO.md)

Ostaje osam kartica, srednji prsten za Garmin Estimated Sweat Loss, odvojena Prehrana, zasebna Analiza trčanja i isključeni stari alati. U izdanju su sačuvane prethodne dorade Prehrane i Analize trčanja.

## C1 · Stanje prethodnih 90 dovršenih dana

[API arhive](studio_analytics/overview_archive.py) proširuje odgovor GET i POST /api/analytics/overview-archive poljima `confirmed` po pokazatelju i `latestSuccess` za najnoviji potvrđeni dohvat unutar razdoblja. Datum se zatvara nakon ponoći u Europi/Zagrebu. Budući datum dohvata nije dokaz uspjeha. [Detalj arhive](frontend/src/overview/ArchiveStatus.svelte) u izborniku **O sažetku** prikazuje pokrivenost i potvrđene dane bez mjerenja zasebno. Pod dnevnim sažecima prikazuje se puls u mirovanju.

[Provjera](frontend/src/overview/archive132.ts) validira prozor i broj provjera prije dopune. Razlikuje prekid veze, neuspjeh API-ja i čekanje. Arhiva se i dalje dopunjava pri otvorenom današnjem Pregledu. Nema novog servisa na računalu. Ručna dopuna pojedinog pokazatelja šalje samo nizove susjednih datuma koje treba osvježiti, najviše 14 po zahtjevu. Svježina za ručno osvježavanje i dokaz uspješnog dohvata nakon kraja dana imaju različite kriterije.

## C2 · Usklađenost izvora

[Poslužitelj](server.py) prepoznaje broj i objekt u Garminovu polju `movement`. Čita `steps.value`, `steps.goal` i `floorsAscended.value` odnosno `floorsDescended.value`. Nula se zadržava, udaljenost se ne uzima kao broj koraka. Zasebni izvor koraka ima prednost u prikazu. Dnevni trend koristi isti način čitanja.

[Pohrana aktivnosti](studio_analytics/health.py) čuva potvrđene snimke ako noviji pokušaj ne uspije. Kod djelomičnog popisa označava obuhvaćene datume i završni dan kao djelomične. Nepokriveni stariji datumi zadržavaju prethodni status. Potpun noviji popis može potvrditi stvarno uklanjanje. Korisničke veze i datum dnevnika ne mijenjaju se automatski.

## C3 · Body Battery

[Detalji](frontend/src/overview/V1Signals.svelte) razdvajaju posljednju točku s vremenom i dnevni sažetak kada se razlikuju. Višednevni graf koristi dnevni sažetak za dovršene dane. [Tijek dana](frontend/src/overview/V1Flow.svelte) prikazuje broj uzoraka kod praznina. Dnevni graf se ne dopunjava interpolacijom.

[Lokalna povijest](frontend/src/overview/battery133.ts) sprema dostupne svježe uzorke sa stvarnim vremenom na otvorenim datumima, za odabrani profil, preglednik i adresu. Dopunjava samo referencu Tijeka dana za prethodnih 28 dana. Uzorci istog vremena iz Garminove povijesti imaju prednost. Izbor od buđenja traži potvrđeno vrijeme buđenja. Svaki datum ima najviše jedan glas. Nije moguća retroaktivna rekonstrukcija nepoznatih mjerenja. IndexedDB, Web Crypto i AES-GCM koriste isti mehanizam kao skice. Paket istječe nakon 29 dana od zadnjeg spremanja, a prozor se skraćuje pri obradi. Može se ukloniti kroz privatnost u **O sažetku**.

## C4 · Provjera ritma

**O sažetku → Ritam sažetka** prikazuje ograničenu provjeru od 14. do 20. prosinca 2026. [Komponenta](frontend/src/overview/RhythmReview.svelte) nakon učitavanja i kratkog vidljivog prikaza sprema samo prvi sat i minutu za pojedini način toga dana, šifru načina i eventualnu dobrovoljnu ocjenu. Tekst razloga dolazi iz [pravila prikaza](frontend/src/overview/rhythm133.ts). Dostupne su ocjene **Prerano**, **Odgovara** i **Prekasno** te pauza i nastavak. Vrijeme prvog prikaza ne dokazuje da je korisnik pročitao tekst.

Evidencija ostaje šifrirana na tom uređaju do 14 dana od zadnje promjene. Dostupna je otključanom profilu preglednika. Nema pozadinskog prijenosa ocjena ni sadržaja dnevnika. Brisanje lokalnih podataka na adresi uklanja i evidenciju. Nakon završetka razdoblja ostaje dostupan samo pregled sačuvanih rezultata do isteka.

## C5 i C6 · Pristupačnost i brzina

Nazivi kontrola uključuju vidljive vrijednosti i ocjene raspoloženja. Pregled koristi indeks vremena za pretraživanje uzoraka oko 96 točaka grafa. Nastavak učitavanja bez promjene relevantnih izvora ne pokreće nepotrebno ponovno spajanje kalendara. HTTP 404 za neobvezni detaljni tok smanjuje ponovljene pokušaje za isti datum tijekom pet minuta. Ručno osvježavanje može odmah pokušati ponovno. Glavni Garminov izvještaj ostaje neovisan.

---

## Povijesna referenca · V1.3.2

**13. prosinca 2026.** · [Aktivacija i provjere](releases/GPS-20261213-overview-v132-01/ACTIVATION.md) · [Korisnička revizija](PREGLED_V1_REVIZIJA.md) · [Preostali rad](PREGLED_V1_TODO.md)

Izdanje zadržava osam kartica, srednji prsten gubitka znojem, zasebne tabove i isključene povijesne alate. Slijede promjene u odnosu na V1.3.1.

## B1 · Ritam dana

U **Prilagodi → Prikaz → Ritam dnevnog sažetka** uređuju se četiri vremenska prozora, zasebno za mobitel i računalo. Zadane vrijednosti ostaju 100 minuta od buđenja, 75 minuta prije treninga, 120 nakon završetka i večer od 20 sati. Postojeće postavke automatski dobivaju te vrijednosti. [Model dana](frontend/src/overview/day13.ts) razdvaja trening od saune, meditacije i disanja. Procjene znojenja iz tih aktivnosti ostaju u dnevnom iznosu. Termin bez satnice ne dobiva odbrojavanje. Kad je poznat završetak aktivnosti, a idući termin nema satnicu, prikazuje se završeni trening. Točno na početku zakazanog treninga prikazuje se poruka o početku. Promjena orijentacije ne briše raspored.

## B2 · Promjene između otvaranja

Prvi potpuni dnevni popis uspostavlja polazište. U **O sažetku → Označi pregledano** ažuriraju se pregledane vrijednosti aktivnosti, gubitka znojem, koraka, energije, sna i HRV-a te pregledane verzije Runna plana. Promjena revizije ponovno prikazuje obavijest. Nepotpun, zastario ili nedovršen popis ne potvrđuje uklanjanje aktivnosti. Usporedba ukupnih ml traži dvije potpune snimke.

Polazište vrijedi do 14 dana u istom pregledniku na istoj adresi. Identitet dolazi iz sažetka lokalne instalacije i Garminova profila. Nema prijenosa između adresa ili uređaja. Ako profil ili pohrana nisu dostupni, koristi se sesijska memorija. Ova aplikacija ima jedan profil i nema zasebnu prijavu u Pregled.

## B3 · Skice dnevnika

**Sačuvaj skicu** ostavlja tekst u otvorenoj stranici. **Skica na uređaju → Sačuvaj skicu na uređaju** izričito sprema šifriranu kopiju do sedam dana. Daljnje promjene traže ponovno spremanje. [Lokalna pohrana](frontend/src/overview/vault132.ts) koristi IndexedDB i Web Crypto AES-GCM s pojedinačnim slučajnim inicijalizacijskim vektorom i neizvozivim ključem profila. Ključ se čuva u istom profilu preglednika. Svaka osoba s pristupom otključanom profilu može otvoriti skicu. Istekle zapise aplikacija uklanja pri pristupu. Uspješno spremanje ili odbacivanje uklanja odgovarajuću verziju skice.

U **O sažetku → Privatnost na ovom uređaju** postoji brisanje svih lokalnih skica i usporedbi na toj adresi uz potvrdu. Otvorene kartice primaju obavijest o brisanju. Pripremljena je i obrada događaja `overview:logout` ako aplikacija uvede odjavu. Brisanje ne uklanja dnevnik iz baze. [Dnevnik](frontend/src/overview/V1Journal.svelte) kod prekida odgovora provjerava postojeću verziju prije ponovnog slanja. Ako se sadržaj već podudara, izostavlja se ponovni upis. Sukob traži pregled i izričito spremanje.

## B4 · Prekidi i mali zasloni

Sat se ažurira i nakon povratka na stranicu. Skica se može otvoriti pri prekidu čitanja dnevnika dok je Pregled već učitan. Za dovršetak upisa potrebna je provjera verzije na poslužitelju. U maloj visini prozora zaglavlje i podnožje dnevnika ne prekrivaju tekst. [Rezultati i granice provjere](PREGLED_V1_REVIZIJA.md)

## B5 · Automatska dopuna

[Poslužitelj](studio_analytics/overview_archive.py) i [provjera u pregledniku](frontend/src/overview/archive132.ts) koriste postojeće tablice health_fetches i health_observations. GET /api/analytics/overview-archive provjerava prethodnih 90 dovršenih lokalnih dana. Obuhvaćeni su san, noćni HRV, dnevni sažeci i stres. Potvrđena odsutnost mjerenja razlikuje se od neuspjelog dohvata. Potpuna provjera svih dana ne znači da svaki dan ima sva mjerenja.

POST na istoj adresi sam određuje najstariji potreban niz do 14 susjednih dana za jedan izvor. Ne prima proizvoljne datume. Koristi se jedno izvođenje odjednom. Kontrola čeka povratak veze ili vidljivosti, usporava nakon ograničenja i ponovno provjerava evidenciju. Nakon neuspjelog pokušaja za taj dan slijedi najmanje 30 minuta čekanja. Automatski rad vezan je uz otvoren današnji Pregled i potvrđen profil. Rezultat je dostupan pod **O sažetku → Garmin · arhiva 90 dana**. Podaci se ne popunjavaju nulama. Nema novog rasporeda na operacijskom sustavu ni izmjene sheme baze.

---

## Povijesna referenca · V1.3.1

**13. prosinca 2026.** · [Aktivacija i provjere](releases/GPS-20261213-overview-v131-01/ACTIVATION.md) · [Korisnička revizija](PREGLED_V1_REVIZIJA.md) · [Preostali rad](PREGLED_V1_TODO.md)

Ova verzija zadržava osam kartica, odvojene postavke za računalo i mobitel, aktivni prsten gubitka znojem i isključene stare alate. Sljedeća pravila zamjenjuju odgovarajuće dijelove opisa V1.3.

## A1 · Aktivnosti i gubitak znojem

- [Poslužitelj](server.py) razrješava odnos višesportskog zapisa i njegovih dijelova prije grupiranja prema datumu početka. [Izračun](studio_analytics/overview_sweat.py) zadržava jednu procjenu po ID-u za dan. Zapis s popisa ima prednost, uključujući stvarnu nulu. Za izostalu procjenu može se koristiti i dostupan svjež detalj istoga ID-a iz predmemorije. Nema skupnog dohvata pojedinačnih detalja prilikom otvaranja Pregleda.
- [Detalji prstena](frontend/src/overview/LossHistory.svelte) zbrajaju dostupne procjene svih odabranih aktivnosti i prikazuju pokrivenost za filtre 7, 28 i 90 dana. Nepotpun zbroj ima oznaku ≥. Kada nema nijedne dostupne vrijednosti prikazuje se crtica. Sauna, meditacija i disanje ostaju u ukupnom iznosu i prikazuju se odvojeno od treninga. Virtualna vožnja pripada biciklu.
- Za usporedbu treba najmanje tri prethodne aktivnosti. Kriteriji su isti sport i poznato okruženje, trajanje ±25 %, temperatura ±6 °C ako obje aktivnosti imaju podatak i prosječni puls ±10 bpm ako je dostupan za odabranu aktivnost. To je približan pokazatelj sličnosti napora. Ako ga nema, prikaz to navodi. Podatak o lokaciji služi samo određivanju okruženja. Koordinate se ne šalju u prikazu gubitka znojem.

## A2 · Body Battery prema satu ili od buđenja

- [Tijek dana](frontend/src/overview/V1Flow.svelte) ima dva načina usporedbe. Od buđenja koristi stvarno protekle minute između buđenja i uzorka. Bez potvrđenog buđenja taj izbor nije dostupan. Ponovljeni lokalni sat bez jednoznačnog vremena izostavlja se iz usporedbe prema satu. Usporedba proteklog vremena koristi stvarne vremenske oznake.
- Za svaki od 28 prethodnih dana [model](frontend/src/overview/personal13.ts) bira najbližu stvarnu točku unutar ±10 minuta. Za prikaz treba sedam različitih dana. Izolirane točke prikazuju se s rasponom bez spajanja preko praznina. Za odabrani uzorak vidljiv je broj usporedivih dana. Stariji klijenti i dalje dobivaju postojeći oblik podataka. Nova trajna arhiva intradnevnih točaka nije uvedena.

## A3 · Radne dionice

Na povezanom intervalnom treningu odabir **Usporedi radne dionice** koristi postojeći GET /api/analytics/run-review za datum i ID stvarnog trčanja. [Prikaz](frontend/src/overview/WorkSummary.svelte) se zatvara pri promjeni veze ili revizije. [Izračun](frontend/src/overview/work131.ts) provjerava izvor, datum, ID i redoslijed. Tempo rada je zbroj vremena radnih dionica podijeljen sa zbrojem njihovih kilometara. Za ciljeve treba potvrđeno podudaranje koraka. Broje se dionice unutar ±5 s/km prema pravilu Analize trčanja. Zajednički cilj ponderiran je udaljenošću i prikazuje se samo ako ga imaju sve dionice. Ostali treninzi zadržavaju ukupan prosjek.

## A4 · Pouzdanost osobne usporedbe

[Pokazatelji](frontend/src/overview/V1Signals.svelte) i [sažetak](frontend/src/overview/V1Summary.svelte) razlikuju početni raspon (7–13 dana), djelomičnu povijest (14–20) i dobru pokrivenost (21–28). Ispod sedam potvrđenih dana nema izračuna. Oznake opisuju broj dana s podacima. Različite vrijednosti na isti datum izostavljaju se iz izračuna. Stara ili nedostupna povijest ne stvara novu usporedbu. P20–P80 i starija provjerena referenca P25–P75 imaju različite oznake. Stres u trenutku mjerenja odvojen je od dnevnog prosjeka.

---

## Povijesna referenca · V1.3

**13. prosinca 2026.** · [Aktivacija i provjere](releases/GPS-20261213-overview-v13-01/ACTIVATION.md) · [Otvorene dorade](PREGLED_V1_TODO.md)

Početni prikaz i dalje ima osam kartica, zasebne postavke za računalo i mobitel te isključene povijesne alate. Offline prototip V1.3 A+B+C+D sa 40 oglednih scenarija ostaje zasebna demonstracija. Aplikacija koristi API dnevnog pregleda, stvarno povezivanje Runna treninga i postojeći dnevnik. Nema demonstracijskih zapisa, promjene plana ni cilja unosa vode.

## A · Sažetak

[day13.ts](frontend/src/overview/day13.ts) i [V1Summary.svelte](frontend/src/overview/V1Summary.svelte) povezuju datum, sat u Zagrebu, buđenje, raspored, završene aktivnosti, stanje izvora i skice. Prvo se odvajaju prošli i budući datum. Za današnji datum prednost ima termin u sljedećih 75 minuta, zatim razdoblje između treninga, do 120 minuta od završetka, večer nakon 20 sati, potvrđen odmor, do 100 minuta od buđenja i ostatak dana. Neodređen termin nema odbrojavanje. Postavke prozora su početne vrijednosti za korisničku provjeru.

Prioritet imaju problemi izvora, promjena plana, provjera veze, sljedeći trening, odstupanja i nedovršena skica. Preostale informacije otvara O sažetku. Snimka aktivnosti, energije i koraka traje u memoriji otvorene stranice s najviše 14 datuma. Satnice i revizije plana dolaze iz postojećeg kalendara. Potvrda ažurira polazište. Nepotpun, stariji ili još nedovršen popis ne potvrđuje brisanje. Dugotrajna povijest promjena nakon zatvaranja stranice ostaje otvorena.

## B · Osobni rasponi i Sweat Loss

- [personal13.ts](frontend/src/overview/personal13.ts) koristi najviše jednu vrijednost po lokalnom datumu iz prethodnih 28 dana. Početni minimum je sedam. P20, P50 i P80 računaju se linearnom interpolacijom na položaju (n−1) × p. Odstupanja u posljednjih sedam dana uspoređuju se sa zasebnim prethodnim prozorima. Kod nedostatnih dnevnih redaka može biti dostupan raniji provjereni raspon P25–P75. U detalju je označena širina 60 % ili 50 %. Osobne usporedbe nemaju medicinsku klasifikaciju.
- Satne usporedbe u [V1Flow.svelte](frontend/src/overview/V1Flow.svelte) koriste dostupne Garminove povijesne točke preko overviewBatteryHistory. Poslužitelj zadržava najbližu stvarnu točku unutar 10 minuta od četvrt sata po danu. Pregled pri izboru vremena ponovno provjerava odmak do 10 minuta. Za prikaz treba sedam dana u istom dijelu dana. Bez uzoraka nema nacrtane reference. Graf ne predviđa buduća mjerenja.
- [overview_sweat.py](studio_analytics/overview_sweat.py) i server.py obrađuju postojeći dohvat. Prikaz 90 dana ne pokreće 90 dodatnih poziva Garminu. Aktivnost pripada lokalnom datumu početka. Roditeljski zapis potiskuje dijelove. Dnevna procjena zadržava provjeru detalja kad je dostupan odgovarajući ID. Povijest čita iznose s popisa, bez zasebnih poziva za pojedinačne detalje.
- [LossHistory.svelte](frontend/src/overview/LossHistory.svelte) prikazuje međuzbroj sporta i saune, ID, trajanje, ml i ml/h. Stopa se računa iz procjene i pozitivnog trajanja u sekundama. Filtar obuhvaća 7, 28 ili 90 dana uključujući odabrani datum. Prazni dani bez aktivnosti nisu nule. Usporedba zahtijeva barem tri ranije aktivnosti iste vrste i okruženja, trajanje ±25 % i temperaturu ±6 °C ako je dostupna. Sauna, današnja aktivnost i nepouzdani popisi izostaju iz usporedbe. Procjena u prstenu nije cilj hidratacije.

## C · Plan i događaji

Kartice Runna i Kalendar zadržavaju stvarne identitete, potvrđivanje, zabranu prepisivanja promijenjene verzije plana, izvorne upute i odvojene vremenske termine. Kod intervala se radne dionice čitaju iz potvrđenih uputa, a ukupni tempo odnosi se na cijelu snimku. Detaljna procjena ponavljanja ostaje u Analizi trčanja. Tjedan razlikuje kilometre povezane s planom i izvan veza. Do cilja uključuje manjak po pojedinim planovima, dok Preostali termini prikazuje zbroj još nepovezanih budućih termina i neraspoređenih današnjih planova. Na Tijeku dana su dostupne stvarne vremenske oznake i odmak najbližeg uzorka za događaje do 15 minuta. Usporedba prije i poslije aktivnosti ima zasebno označene prozore od 30 minuta.

## D · Personalizacija i skice

Zadržan je ključ postavki V1.1. Zadani je način „Ručno”, a „Prema danu” koristi stanje pri otvaranju datuma. Osvježavanje ne mijenja poredak. U četiri glavna pokazatelja dostupan je i Gubitak znojem. Dodatne informacije energije, HRV-a i znojenja neovisne su po uređaju. Postojeće dijaloge i povratak u Analizu trčanja provjeravaju aktivni testovi.

[V1Journal.svelte](frontend/src/overview/V1Journal.svelte) koristi 500 znakova za dnevni osjećaj, razlikuje prazno i 0 i čuva postojeći RPE i bolnost. Ručno sačuvana skica i neuspjeli pokušaj ostaju u memoriji otvorene stranice uz izvorni datum za ovu instalaciju s jednim profilom. Pri sukobu se učitava noviji sadržaj i zadržavanje vlastitog teksta traži zasebno spremanje s provjerenom verzijom. Ponovno učitavanje stranice briše memorijsku skicu. Privatni tekst ne upisuje se automatski u lokalnu pohranu.

---

# Povijesna referenca · V1.1


## Sastav, ponašanje i tehnička referenca V1.1

**Stanje 13. prosinca 2026.** Pregled V1.1 je početni dnevni prikaz Garmin Performance Studija. Dokument opisuje ugrađenu verziju nakon provjere stvarnih planova. Za odluke o sljedećim izmjenama služe [korisnička revizija i svih 11 nalaza](PREGLED_V1_REVIZIJA.md) i [prioriteti popravaka s kriterijima prihvata](PREGLED_V1_TODO.md). [Specifikacija V2.5](PREGLED_V2_5_SPECIFIKACIJA.md) opisuje raniji offline prototip i njegove ogledne podatke. Kad se razlikuju, za V1 vrijedi ova referenca.

Korisnik bira datum, čita sažetak, pregledava plan, provjerava izvedbu i po želji bilježi osjećaj ili napor. U aplikaciji nema birača oglednih scenarija. Svih 15 primjera iz prototipa postoji u provjerama ponašanja.

**Aktivno izdanje** `GPS-20261213-overview-v11-03` · [zapis provjere i povrata](releases/GPS-20261213-overview-v11-03/ACTIVATION.md).

**Aktivirana dorada nakon revizije V1.1** obuhvaća čitljivost prstena i odvojene podatke o starosti i potpunosti procjene.

## Sadržaj

1. [Brza karta](#brza-karta)
2. [Granice prikaza i stari ulazi](#granice-prikaza-i-stari-ulazi)
3. [Dnevni sažetak](#dnevni-sažetak)
4. [Dnevnik, napor i zaštita od prepisivanja](#dnevnik-napor-i-zaštita-od-prepisivanja)
5. [Ciljevi i trenažno opterećenje](#ciljevi-i-trenažno-opterećenje)
6. [Plan treninga, raspored i prognoza](#plan-treninga-raspored-i-prognoza)
7. [Kalendar, revizije i ručno povezivanje](#kalendar-revizije-i-ručno-povezivanje)
8. [Mjerenja kroz dan i povijest](#mjerenja-kroz-dan-i-povijest)
9. [Prilagodba i dostupnost](#prilagodba-i-dostupnost)
10. [Tehnologije i tok izvršavanja](#tehnologije-i-tok-izvršavanja)
11. [Održavanje i ponovna provjera](#održavanje-i-ponovna-provjera)

### Što je novo u V1.1

| Područje | Pravilo u V1.1 |
|---|---|
| Sažetak | Najprije prikaži nejasnu vezu. Za povezani trening usporedi cilj i izvedbu. Kod više planova pokaži broj povezanih i ukupan broj. Dok traje dohvat razlikuj čekanje, nepotpunost i završeni odgovor. Dnevni kilometri uključuju i trčanja izvan plana. |
| Svježina | „Dohvat izvora” označava vrijeme odgovora. „Zadnje mjerenje” ima vrijeme uzorka i u kompaktnom sažetku. Broj potpunih izvora prikazan je uz vrijeme dohvata. |
| Mobitel i tipkovnica | Kraće zaglavlje, vidljiv fokus i razmak do fiksne donje trake. Ostaju birač datuma, osvježavanje, strelice i povratak na danas. |
| Tijek dana | Prikaži samo skupine koje imaju stavke. Sa samo jednom skupinom izostavi cijeli red filtara. |
| Tumačenje | Objašnjenja ukupne dnevne potrošnje, ACWR-a i subjektivne ocjene napora u odgovarajućem detalju. |
| Brzina | Brojčani i datumski format koriste već stvorene objekte Intl. Procjena znojenja ne traži novi Garmin poziv. |
| Aktivnost i ciljevi | Zadržani koraci i minute intenziteta. Srednji prsten i Kretanje prikazuju procijenjeni gubitak znojem. U kompaktnom profilu skrivene su ponovljene trake. |

### Garmin Estimated Sweat Loss

[Poslužiteljski izračun](studio_analytics/overview_sweat.py) obrađuje potpuni raspoloživi popis aktivnosti za lokalni datum početka. [server.py](server.py) šalje ga u dnevnom odgovoru kroz `normalized.overviewSweat`. [Prikaz](frontend/src/overview/sweat.ts) prihvaća samo isti datum i uspješan izvor aktivnosti. Nema promjene sheme SQLite ni upisa u dnevnik prehrane.

- Ulaz je `waterEstimated` u ml iz zapisa aktivnosti ili `summaryDTO`. Detalj posljednje aktivnosti može dopuniti popis samo uz isti identifikator. Ne koriste se potrošene kalorije, količina unesene vode ni zadani dnevni cilj.
- Obrađuju se svi sportovi, uključujući stvarne zapise izvan Runna plana. U ukupni gubitak ulaze i Garminove procjene za saunu kad postoje. Sauna je izdvojena u detalju. Tjedno trajanje treninga i dalje izostavlja saunu.
- Broji se po jedan zapis po identifikatoru. Bez identifikatora pomoćni ključ je kombinacija lokalnog početka, naziva i vrste. Ako su roditeljska aktivnost i njena dionica identificirane u istom danu, prednost ima roditelj.
- Rezultat sadrži `date`, `entries`, `covered` i `ml`. Stavke imaju `name`, `time`, `sauna` i `ml`. Zbroj se zaokružuje tek nakon zbrajanja. Pojedinačni prikazi mogu odstupati za mililitar. Odsutnost svih procjena prikazuje se crticom, a izmjerena nula kao 0 ml. Nepotpuni prikaz navodi poznati iznos i obuhvat.
- Boja srednjeg prstena je plava. Puni krug predstavlja najmanju cijelu litru koja pokriva iznos, uz minimalnu skalu 1 l. Za 1 216 ml skala je 2 l i obojeno je 60,8 % kruga. Zbog promjenjive skale pri usporedbi dana koristi broj u ml. Skala nema značenje cilja. Detalj sadrži pročitane procjene uz naziv i vrijeme aktivnosti.
- Na primjer, 884 ml za trčanje i 332 ml za bicikl uz saunu bez procjene daje najmanje 1 216 ml, obuhvat 2/3. Dan bez zapisa, izostanak procjene, stariji odgovor i učitavanje imaju odvojene oznake.

#### Dorada nakon revizije V1.1 · produkcija

Središte prstena koristi isti iznos u ml kao red uz prsten. Dodir središta otvara podatak koji je trenutačno u njemu prikazan. Početni odabir je gubitak znojem. Promjer prikaza je 144 do 180 px. Kad je unutar kartice dostupno 310 px ili manje, popis se premješta ispod prstena. Dostupni su zasebni gumbi i pristupačan naziv s iznosom i obuhvatom.

| Stanje odabranog dana | Iznos u oglednom primjeru | Što se može zaključiti |
|---|---|---|
| Stariji popis, obje procjene dostupne | 1.216 ml | Zadnji poznati zbroj za 2/2. Oznaka „Stariji zapis” navodi datum i vrijeme dohvata kad su poznati. |
| Svježi popis, jedna od tri procjene nedostaje | ≥ 1.216 ml | Poznati dio za 2/3. U detalju je uz aktivnost bez procjene crtica. |
| Stariji popis s nepotpunim dohvatom | ≥ 1.216 ml | Vide se i „Stariji zapis” i „Nepotpun popis”. Omjer pokriva samo primljene zapise. |
| Nijedna procjena nije dostupna | — | Zasebni statusi za prazan popis, nedostupnu procjenu i neuspješan dohvat. |

Polje `incomplete` u `normalized.overviewSweat` čuva nepotpunost popisa neovisno o statusu izvora. Poslužitelj pri ponovljenim greškama zadržava stvarni obuhvat spremljenog odgovora. Ako nedostaje stranica ili je dosegnut limit stranica, popis se smatra nepotpunim. Oznaka `usedDetail` uključuje starost detalja aktivnosti samo kad njegova procjena sudjeluje u zbroju. `sources.activities.partial` zadržava dosadašnje značenje za ostale potrošače.

Prsten i Kretanje koriste isti model. Starost proizlazi iz `freshness`, a vrijeme iz najstarijeg relevantnog starog dohvata `fetchedAt` u zoni Europe/Zagreb. Samo čekanje na osvježavanje ne dodaje znak ≥. Novi odgovor zamjenjuje cijeli dnevni zbroj, uključujući naknadno izmijenjene ili uklonjene aktivnosti.

[Python testovi](tests/test_overview_v11.py) uključuju nedostupne vrijednosti, nulu, pogrešan datum, duplikate, 18 aktivnosti i višesportski zapis. [Testovi sučelja](tests/e2e/overview-v11.spec.ts) obuhvaćaju dodir, tipkovnicu, povećanje osnovnog teksta, prozore različitih širina i promjenu dana.

## Brza karta

| Kartica i sidro | Odgovara na pitanje | Dostupne radnje | Uvjet prikaza |
|---|---|---|---|
| Dnevni sažetak · `#day-summary` | Što je za ovaj datum najvažnije? | Dnevnik, provjera treninga, objašnjenje, osobna usporedba, izvori, odabrani pokazatelji | Svaki dan. Budući datum ima plan bez dnevnika i današnjih mjerenja. |
| Runna trening · `#day-runna` | Koji trening je na rasporedu i kako se izvedba uklapa? | Upute, dionice, raspored, uvjeti, odabir aktivnosti, potvrda ili poništavanje, analiza i ocjena napora | Postoji i kad plan nedostaje. Tekst ovisi o dostupnosti rasporeda i aktivnosti. |
| Kalendar treninga · `#day-week` | Što je planirano, koliko je odrađeno i što preostaje? | Tri raspona, objašnjenje, sedam dana, dijalog jednog dana, izravan plan i analiza | Svaki datum. Neuspjeli zahtjev ima vlastiti ponovni pokušaj. |
| Tijek dana · `#day-flow` | Kada se dogodila promjena i koja je aktivnost tada zabilježena? | Serije, odabir vremena, događaji, filteri, usporedba, analiza treninga | U budućnosti se na istom mjestu prikazuje raspored dana s poveznicama na trening i prognozu. |
| Aktivnost i ciljevi · `#day-movement` | Kakav je napredak prema dostupnim ciljevima? | Prsteni, brojčani detalji, koraci, aktivnost | Danas ili u prošlosti uz barem jedan podatak o kretanju, aktivnostima ili aktivnoj potrošnji. |
| Mjerenja dana · `#day-measurements` | Koji su detalji sna, oporavka, kretanja i zona? | Četiri podkartice, dan ili sedam dana za zone, detalji i trendovi | Dostupna mjerenja ili kretanje. Nedostupne pojedinačne vrijednosti nose crticu. |
| Vremenska prognoza · `#day-weather` | Kakvi su uvjeti za odabrani dan i sat? | Satnice, povratak na sada, ponovni pokušaj | Svaki datum, uz jasno stanje kad odabrani dan nema prognozu. |
| Trenažno opterećenje · `#day-load` | Kakav je status treninga i što čini zadnjih sedam dana? | Poveznice na opterećenje, usporedbu i plan | Trenutačni ili raniji datum s raspoloživim statusom, opterećenjem ili trčanjima. |

Ovo je zadani redoslijed. Broj kartica ovisi o dostupnosti podataka i korisnikovim postavkama. Sažetak i plan na širem zaslonu čine prvi red. Kalendar zauzima cijelu širinu. Tijek dana dijeli donji dio s manjim karticama. Kad nema krivulje Body Battery, kartice se mogu složiti u parove kako bi se izbjegao velik prazan stupac.

## Granice prikaza i stari ulazi

- Prehrana ostaje mjesto za obroke, namirnice, kalorijske ciljeve, recepte i zalihe. V2.4 je izostavljen. Aktivna potrošnja u Pregledu prikazuje Garminove kcal. Nema novog uređivača unosa ni računanja prehrambenog salda.
- Trening & Load zadržava svoju analizu i upravljanje aktivnostima. Odabir iz Pregleda otvara postojeći izvještaj s identitetom trčanja. Dodatna poveznica u analizi vraća na događaj kad postoji odgovarajuća aktivnost istog dana.
- Laboratorij sadrži nalaze i EKG. Detalji oporavka, osobne baze i povijesti pripadaju Pregledu. Prefiks `lab-` na nekim starim sidrima održava kompatibilnost ranijih adresa.
- **Isključeno od izdanja GPS-20261213-overview-v11-03.** Garminovi dnevni signali, Ciljevi i potrošnja energije, Izvještaj, raspored i prognoza, Oporavak i zdravlje, Nakon treninga i kroz tjedan, Zajednički pregled oporavka, Kako se tjedan promijenio te Detalji i postavke ostaju u povijesnom kodu. Daljnji razvoj koristi osam V1 kartica. Stari paneli, njihovi obrasci, grafovi i izvještaji više se ne pokreću.
- [Navigacija](frontend/src/lib/dashboardViews.ts) izdvaja EKG u Laboratorij prije uklanjanja starih dijelova predloška. [Dnevni podaci](frontend/src/legacy/dashboard.ts) i dalje opslužuju kartice, uključujući dnevnik i temperaturu kože. Dnevnik iz sažetka i RPE ostaju aktivni. Nema prijenosa starih alata u druge tabove.

| Ulaz | Radnja |
|---|---|
| `/` i `/?pregled=v1` | Produkcijski Pregled V1. |
| Parametri `pregled=klasicni`, `dan`, `tijek` i `trening` | Otvaraju aktualni V1.1. Stari rasporedi ostaju samo u izvornom kodu. |
| Pregled, Trening, Tjedan, Tijek, Ciljevi | Prečaci vode na `#overview-today`, `#day-runna`, `#day-week`, `#day-flow` i `#day-movement`. Dinamički se izostavljaju skrivene kartice. „Trening” unutar tih prečaca ostaje u Pregledu. |
| Više ili tri točke | Dostupne kartice, privremeno otvaranje skrivenih i prilagodba prikaza. |
| Strelica pokraj Više | Sklapa samo prečace Pregleda. Četiri glavna taba ostaju dostupna. |
| Ranija sidra | Aktivnost vodi na Ciljeve, plan i izvještaj na Runna trening, vrijeme na prognozu, Body Battery na Tijek, a san, temperatura i zone na Mjerenja. Ostala registrirana povijesna sidra Pregleda vode na početak. |

## Dnevni sažetak

[OverviewV1.svelte](frontend/src/overview/OverviewV1.svelte) povezuje [V1Summary.svelte](frontend/src/overview/V1Summary.svelte), [V1Ridge.svelte](frontend/src/overview/V1Ridge.svelte) i [V1Signals.svelte](frontend/src/overview/V1Signals.svelte). Ilustracija je lokalni SVG. Dnevno i noćno stanje ovise o vremenu u Zagrebu. Na današnjem datumu jutro traje do 12 sati, dnevni pregled do 18 sati, potom je večernji. Noćni motiv uključuje se prije 5 i od 20 sati. To je kontekst sučelja, bez modela izlaska sunca.

1. Za plan koji traži odluku sažetak nudi provjeru veze. Dnevnik ostaje dostupan za danas i prošle datume.
2. Ako postoji potvrđena dnevna kilometraža, naslov prikazuje prijeđene kilometre trčanjem. Kad dnevni zbroj nije dostupan, moguće je prikazati broj zapisanih aktivnosti.
3. Slijede kilometraža ili naslov odabranog plana, potvrđen dan bez plana, budući datum, stanje čekanja ili Garminov uvid. Za oznaku dana bez plana potreban je potpun raspored za datum.
4. **O sažetku** otvara objašnjenje i usporedbu sna, HRV-a i pulsa u mirovanju. Broj potpunih izvora uključuje konfigurirane izvore koji su uspjeli bez oznaka nepotpunosti ili zastarjelosti. Prikazano vrijeme dohvata je najnovije valjano vrijeme uspješnog odgovora među izvorima. Za aktualnost pojedinog mjerenja mjerodavno je vrijeme tog uzorka.
5. Prethodni i sljedeći dan te povratak na **Danas** koriste zajednički odabir datuma. Sat ostaje vezan uz Zagreb. Kod budućeg datuma raspored i vrijeme imaju prednost, a upisi osjećaja su nedostupni.

## Dnevnik, napor i zaštita od prepisivanja

Brzi obrazac je u [V1Journal.svelte](frontend/src/overview/V1Journal.svelte). Puni dnevnik i detalj aktivnosti održava [dashboard.ts](frontend/src/legacy/dashboard.ts). [API klijent](frontend/src/lib/api.ts), [Pydantic modeli i rute](app.py), [SQLite operacije](server.py) i [ručna ocjena aktivnosti](studio_analytics/activity_review.py) čine isti put do zapisa.

| Podatak | Raspon i vlasništvo | Što se mijenja |
|---|---|---|
| Raspoloženje | Cijeli broj 1–5, neobvezno | Ponovni odabir iste ocjene uklanja je. |
| Umor | 0–10, neobvezno | Nula je valjana ocjena. „Ukloni ocjenu” briše samo taj odgovor. |
| Dnevna bilješka | Do 500 znakova | Brzi obrazac učitava cijeli tekst. Na pogrešku ostavlja skicu u otvorenom dijalogu. |
| Dnevna ocjena napora i bolnost | 0–10, iz punog dnevnika | Brzi obrazac izostavlja ta dva polja. Poslužitelj zadržava postojeće vrijednosti. |
| Napor konkretne aktivnosti | Cijeli broj 0–10 i bilješka do 240 znakova | Zaseban unos uz ID i datum aktivnosti. Za potpuno uklanjanje potrebno je ukloniti ocjenu i isprazniti bilješku. |

**Dnevnik.** `GET /api/journal?date=D` vraća zapis, povijest i događaje. `POST /api/journal` razlikuje izostavljeno polje od izričitog uklanjanja. Pydantic prosljeđuje samo poslana polja. `expectedUpdatedAt` sadrži prethodnu verziju ili izričiti `null` za prvi unos. U transakciji `BEGIN IMMEDIATE` uspoređuje se prethodno stanje, nadopunjuju zadržana polja i tek tada sprema ili uklanja potpuno prazan red u `daily_journal`. Budući datum se odbija. Stari klijenti mogu izostaviti zaštitno polje.

**RPE aktivnosti.** `GET` i `POST /api/activities/{activityId}/rpe` koriste tekstualni ID. Brzi i puni obrazac pri spremanju šalju `expectedDate`, `expectedRpe` i `expectedNote`. Poslužitelj uspoređuje snimku s aktualnim zapisom. Ručno unesena ocjena usklađuje se s postojećom recenzijom aktivnosti. Podaci sata i dnevni RPE ostaju odvojeni.

**Sukob.** HTTP 409 čuva skicu u dijalogu, objašnjava zašto spremanje nije prošlo i nudi izričito ponovno učitavanje. To odbacuje lokalnu skicu. Ako se isti zapis već uređuje u punom obrascu, korisnik se usmjerava na taj obrazac. Uspješni brzi upis osvježava pripadajući detalj. Zaštita od prepisivanja ovisi o slanju verzije. Nema automatskog spajanja dviju tekstualnih bilježaka ni trajne pohrane neposlane brze skice nakon zatvaranja stranice.

## Ciljevi i trenažno opterećenje

[V1Goals.svelte](frontend/src/overview/V1Goals.svelte) povezuje korake i minute intenziteta iz [overviewActivity.ts](frontend/src/lib/overviewActivity.ts) s procjenom gubitka znojem. Klik na prsten ili red prikazuje pripadajući detalj. Za korake i intenzitet prikaz ostaje ograničen na puni krug uz broj koji može prijeći 100 %. Srednji prsten prikazuje količinu prema gore opisanoj ljestvici. Potrošnja ima zasebno objašnjenje.

[overviewTraining.ts](frontend/src/lib/overviewTraining.ts) čita status, naglasak, akutno i kronično opterećenje i njihov omjer ACWR iz odgovarajućeg datiranog odgovora. Drugi red sadrži broj trčanja, udaljenost i zabilježeno opterećenje kroz sedam dana. Prikaz ne dopunjuje nepoznate vrijednosti proizvoljnim pragovima. U detalje vode `#training-load`, `#running-comparison` i `#performance-plan`. Zbrojevi opterećenja i kalendar različito tretiraju obuhvat sportova, vrijeme i učitanost arhive. Za konkretan rezultat treba čitati oznaku razdoblja i pokrivenosti uz taj broj.

## Plan treninga, raspored i prognoza

U Pregledu postoje tri odvojene radnje. **Odabir treninga** mijenja sadržaj Runna kartice. **Otvori cijeli dan** mijenja datum Pregleda i učitava dnevne podatke. **Poveži trčanje s planom** sprema odluku za određenu reviziju plana. Pregled uputa, odabir datuma u kalendaru i promjena probnog termina ne upisuju podatke u Runnu ili Garmin.

### Što se mijenja odabirom datuma

Oznaka **D** predstavlja datum u zaglavlju, a **T** današnji datum u zoni `Europe/Zagreb`. Kalendar se ravna prema D. Prognoza se ravna prema T. Kad korisnik pregleda neki drugi dan, mjerenja u sažetku ostaju vezana uz D sve dok izričito ne otvori novi datum.

| Mjesto i radnja | Što se prikazuje | Učinak na ostale kartice |
|---|---|---|
| Runna → **Raspored** | Učitani planovi od D nadalje, satnice, trajanja, udaljenosti i oznake arhive ili povezivanja. Kad je D danas i postoji sažetak `plan7d`, prikazuje se i koliko treninga ima poznatu udaljenost. | Odabir mijenja plan na kartici. **Natrag** vraća zadani izbor. |
| **Kalendar treninga** → datum | Dijalog **Pregled dana** s planovima, aktivnostima i dostupnim mjerenjima ili prognozom. Strelice se zaustavljaju na prvom i zadnjem danu prikazanog razdoblja. | Datum u zaglavlju ostaje isti. Dijalog se zatvara gumbom, tipkom Escape ili klikom izvan njega. |
| **Otvori trening** ili **Provjeri plan** | Kartica `#day-runna` otvara upravo odabranu stavku, čak i ako pripada drugom datumu. | Šalje se `overview:jump` s ključem `trening`. Sažetak i mjerenja zadržavaju datum D. |
| **Otvori cijeli dan** | Dostupno u pregledu drugog dana ili njegovim izvornim uputama. | Funkcija `changeDate` mijenja zajednički `#date` i šalje događaj `change`. |
| **Analiza trčanja** | Otvara postojeći izvještaj odabranog trčanja prema ID-ju. | Ako je trčanje drugog datuma, analiza prelazi na datum aktivnosti. |

Sastav kartica određuje [OverviewV1.svelte](frontend/src/overview/OverviewV1.svelte). [day.ts](frontend/src/overview/day.ts) dijeli dnevne podatke i prognozu. [trainingV1.ts](frontend/src/overview/trainingV1.ts) povezuje Svelte spremišta `calendar`, `pickedPlan`, `trainingSummary`, `linking` i `linkMessage`. [trainingV1Sheet.svelte](frontend/src/overview/trainingV1Sheet.svelte) koristi izvorni HTML `dialog` i `showModal()`.

### Kako Runna kartica bira plan

[V1Plan.svelte](frontend/src/overview/V1Plan.svelte) prikazuje plan koji je korisnik odabrao ako je još dostupan. U suprotnom prednost ima plan za D kojem treba provjeriti vezu, zatim prvi plan za D. Samo kad je D danas i nema plana za taj dan kartica može prijeći na prvi sljedeći trening. Razlikuju se potvrđeno prazan raspored, učitavanje i nedostupan izvor. Prikaz sljedećeg treninga zadržava njegov datum i sat.

| Izvor | Polja i pravila odabira |
|---|---|
| `GET /api/analytics/overview-week?start=YYYY-MM-DD` | Planovi s `id` i `revision` imaju prednost za svaki dan koji ih sadrži. Učitani tjedni spajaju se prema datumu. Kod preklapanja prednost ima aktivno razdoblje. Prazan dan s `planCoverage = complete` ostaje prazan. |
| `GET /api/dashboard?date=YYYY-MM-DD` | `normalized.runnaSchedule` daje `referenceDate`, `nextRun`, `upcomingRuns` i `plan7d`. Prikaz provjerava `ok`, konfiguraciju, `sources.runnaCalendar` i pripada li referentni datum današnjem danu. Ako datum nedostaje, koristi se T. Prvi zapis s istim datumom i naslovom dopunjava se iz `nextRun`. |
| Povijesni izvještaj | Pregled više ne poziva `POST /api/analytics/training-decision`. Planovi dolaze iz dnevnog odgovora i kalendara. |

Planovi su poredani po datumu i satnici. Ključ za odabir verzioniranog plana sastoji se od `id` i `revision`. Promjena datuma u zaglavlju ili današnjeg dana briše taj privremeni odabir. Popis **Raspored** ograničen je na učitane podatke. Poveznica **Cijeli plan i izvedba** vodi na `#performance-plan`.

Stariji odgovori u predmemoriji mogu sadržavati Runna izvještaj s početnim oznakama `Summary`, `Distance`, `Time` i `Avg Pace`. [Model treninga](frontend/src/lib/overviewTraining.ts) izostavlja ga prije spajanja. Ako bi izvještaj mogao utjecati na spremljeni zbroj `plan7d` ili `plan14d`, taj zbroj privremeno ostaje skriven. Postupak ponovnog uvoza i zaštite arhive opisan je u poglavlju o kalendaru.

#### Trajanje, udaljenosti i dionice

- [overviewTraining.ts](frontend/src/lib/overviewTraining.ts) čita `date`, `title`, `start`, `allDay`, `description`, `distanceKm`, `intervalDistanceKm`, `distanceStatus`, `durationRangeSeconds`, `durationSeconds` i `runnaUrl`. Datumi sa zonom pretvaraju se u zagrebačko vrijeme. Cjelodnevni događaj dobiva oznaku **Bez satnice** i ne nasljeđuje trajanje cijeloga kalendarskog dana.
- Procjena trajanja prihvaća pozitivan raspon čija gornja granica nije manja od donje. Ako je poznata samo donja procjena, prikazuje se ona. Arhivski zapis može donijeti `durationMinSeconds` i `durationMaxSeconds`. Odbrojavanje se pojavljuje za izvorni današnji početak unutar 90 minuta u prikazu plana bez odabrane izvedbe.
- [overviewRunna.ts](frontend/src/lib/overviewRunna.ts) koristi pozitivnu ukupnu udaljenost. Kad ona nedostaje, broj se može dopuniti samo ako se završetak naslova i prepoznato zaglavlje uputa slažu. Poznata duljina jednog intervala označava se riječima **po intervalu**.
- [trainingV1Phases.ts](frontend/src/overview/trainingV1Phases.ts) prepoznaje jednostavne dionice u metrima ili kilometrima i ponavljanja oblika `4 × (800m at 4:35/km + 200m easy jog)`. Za grafički prikaz zbroj svih dionica u metrima mora odgovarati zaokruženoj ukupnoj duljini. Odabirom segmenta ili retka otvara se isti raspon kilometara, udio treninga i dostupno objašnjenje. **Izvorne upute** otvaraju i pojedinačne raspone rada i oporavka.
- Neprepoznata struktura ostaje čitljiva na jeziku plana. Kartica tada prikazuje do četiri retka, a dijalog sve raspoložive retke. Upute su očišćene od ponovljenog zaglavlja i završne poruke aplikacije kad ih je moguće prepoznati. Vanjska poveznica prihvaća samo `https://club.runna.com` bez ugrađenih pristupnih podataka.

### Usporedba plana i izvedbe

Usporedba koristi `distanceMeters`, `elapsedSeconds`, `durationSeconds`, `paceSecondsPerKm`, `avgHeartRate` i `calories`. Za trajanje prednost ima pozitivno ukupno proteklo vrijeme. Ako izvor nije poslao tempo, za trčanja s poznatim pozitivnim trajanjem i udaljenošću računa se `durationSeconds / km`. Razlika u metrima računa se prije zaokruživanja prikazanih kilometara. Traka napretka završava na 100 %, tekst čuva i višak.

| Stanje `link.state` | Što korisnik može učiniti |
|---|---|
| `none` | Pregledati plan i odabrati kandidata ako ga je poslužitelj vratio. |
| `matched` ili `confirmed` | Provjeriti automatsku ili ručno potvrđenu vezu. Poznata izvedba kraća od plana označava se kao djelomična. Ako nedostaje usporediva udaljenost, prikazuje se samo veza. |
| `needsReview` ili `revoked` | Provjeriti aktivnost prije potvrde. Kod `changed` prikazuje se promjena plana i poznati `previousKm`. Poništavanje ostavlja izvornu aktivnost dostupnom. |

Odabir je ograničen na zapise koji se mogu analizirati i čiji se ID nalazi u `link.candidates`. Uz aktivnosti istoga dana mogu se ponuditi i zapisi prethodnog ili sljedećeg dana iz `link.associated`. Ako postoji jedan kandidat na datum plana, kartica ga može unaprijed prikazati kao **Nepovezano**. Kad ih je više, korisnik odabire trčanje iz popisa. Izbor kandidata omogućuje analizu prije potvrde veze. Susjedna aktivnost za usporedbu ne povećava zbroj kilometara dana plana.

**Poveži trčanje s planom** i **Poništi povezivanje** pozivaju `POST /api/analytics/overview-links`. Tijelo sadrži `start`, `planId`, `revision`, `activityId`, `expectedVersion` iz `link.version` te `action` s vrijednošću `confirm` ili `revoke`. Dok se čeka odgovor, ponovno slanje je onemogućeno.

Po uspjehu se preuzima vraćeno stanje tjedna, uklanjaju ostali ranije učitani tjedni i po potrebi ponovno čita razdoblje u prikazu ili ono koje sadrži D. Sažetak za D preuzima poruku o potrebnoj provjeri ili potvrđenoj vezi. Zakašnjeli odgovor nakon promjene D pokreće osvježavanje novog prikaza. Kod HTTP 409 korisnik treba osvježiti raspored i provjeriti odabir. Kod drugih pogrešaka spremanje ostaje nepotvrđeno. **Osvježi raspored** omogućuje ponovnu provjeru.

### Kalendar i pregled pojedinog dana

[V1Week.svelte](frontend/src/overview/V1Week.svelte) prikazuje sedam datuma s uključivim granicama. Prvi je prikaz kalendarski tjedan. Ako D nije danas, nazivi izbora izričito spominju odabrani datum ili tjedan.

| Kad je D danas | Kad je D različit od T | Granice |
|---|---|---|
| Ovaj tjedan | Odabrani tjedan | Ponedjeljak do nedjelje tjedna koji sadrži D |
| Zadnjih 7 dana | 7 dana do datuma | D − 6 do D |
| Sljedećih 7 dana | 7 dana poslije | D + 1 do D + 7 |

[weekApi.ts](frontend/src/overview/weekApi.ts) provjerava uspjeh odgovora, traženi `start`, prisutnost `totals` i sedam uzastopnih stavki `days` s popisima `plans` i `activities`. Isti početni datum nema dva istodobna dohvata. Napuštanje dnevnog prikaza prekida zahtjeve za čitanje preko `AbortController`. Neuspjelo osvježavanje zadržava postojeći tjedan s upozorenjem ako je već učitan. Bez ranijeg odgovora zbrojevi ostaju nepoznati i dostupan je **Pokušaj ponovno**.

[trainingV1Week.ts](frontend/src/overview/trainingV1Week.ts) oblikuje status dana iz planova, aktivnosti i pokrivenosti `planCoverage` i `activityCoverage`. Razlikuju se `complete`, `partial`, `missing`, `stale` i `future`. Pločica daje prednost potrebnoj provjeri, zatim poznatom trčanju, planu i drugoj aktivnosti. Oznaka **Slobodno** zahtijeva potvrđeni raspored bez planova i izostanak zabilježenog treninga uz potpun ili budući status aktivnosti. Na uskom zaslonu ostaju datum i ikona, a pristupačan naziv zadržava opis.

Pet vrijednosti preuzima se iz odgovora tjedna. **Planirano** čita `plannedKm`, **Otrčano** čita `actualKm`, **Preostalo** čita `remainingKm`, **Trčanja po planu** prikazuju `completed / planned` kad je nazivnik pozitivan, a **Sve aktivnosti** prikazuju `seconds` u satima, minutama i sekundama. Otrčani kilometri uključuju i nepovezana trčanja. Preostala udaljenost zbraja `max(0, plan − povezano trčanje)` za svaki plan s dovoljnom pokrivenošću. Ako potvrda još nedostaje, preostalo i broj dovršenih planova ostaju nepoznati. Višak jednog treninga ne smanjuje obvezu drugoga. Trajanje uključuje ostale sportove i izuzima saunu. `partial` označava ograničenu pokrivenost. Poznata nula ostaje nula, nepoznata vrijednost dobiva crticu.

U dijalogu dana mogu se pregledati svi dostupni planovi i aktivnosti. Za D se koriste vrijednosti iz [overviewHealth.ts](frontend/src/lib/overviewHealth.ts). Za drugi prošli ili današnji datum traži se redak u `normalized.recoveryTrends`. Ako cijeli redak nedostaje, [analyticsApi.ts](frontend/src/lib/analyticsApi.ts) traži `GET /api/analytics/health` s istim početnim i završnim datumom za `sleepSeconds`, `bodyBattery`, `hrv` i `restingHeartRate`. Prazna polja postojećeg retka ostaju prazna. Za budućnost se prikazuje dostupna prognoza u terminu plana ili u podne kad satnica nije zadana.

### Analiza trčanja, napor i Tijek dana

[trainingV1Actions.svelte](frontend/src/overview/trainingV1Actions.svelte) i kalendar koriste identitet aktivnosti. ID se prenosi kao tekst od 1 do 20 znamenki. Brojčani ID prihvaća se samo ako je siguran cijeli broj u JavaScriptu. Za analizu je potreban valjan datum i podržan tip `running`, `trail_running`, `track_running` ili `treadmill_running`. Isključeni su sauna i zapisi izričito označeni kao druga aktivnost.

- **Analiza trčanja** vodi na `#run-analysis`. Nakon promjene prikaza [selectedRun.ts](frontend/src/lib/selectedRun.ts) prenosi `activityId`, `activityType` i `date` kroz `analysisTarget`. Dva trčanja istog naslova razlikuju se prema ID-ju.
- **Detalji aktivnosti** za druge zapise s valjanim ID-jem vode na `#activity-details`. Događaj `analytics:activity-select` prenosi izvorni zapis aktivnosti.
- **Ocijeni napor** šalje `overview:rpe` s poljima `id`, `date` i `name`. [V1Journal.svelte](frontend/src/overview/V1Journal.svelte) najprije čita postojeću ocjenu i bilješku preko `GET /api/activities/{id}/rpe`. Pri spremanju šalje `rpe`, `note`, `expectedDate`, `expectedRpe` i `expectedNote` na istu rutu metodom POST. Otvaranje ocjene ne potvrđuje vezu s planom.
- **Tijek dana** uz trčanje dostupan je kad datum aktivnosti odgovara D. [RunAnalysis.svelte](frontend/src/analytics/RunAnalysis.svelte) nudi **Prikaži u Tijeku dana** kad se odabrani ID nalazi među dostupnim trčanjima istog dnevnog odgovora. Poveznica `#day-flow` i događaj `overview:jump` prenose odabir u [V1Flow.svelte](frontend/src/overview/V1Flow.svelte).

### Bjelovar i probni termin treninga

Probni termin dostupan je samo za današnji ili budući plan bez prikazane izvedbe ili kandidata za usporedbu. Za cjelodnevni plan gumb za povratak glasi **Bez satnice**.

[weather_forecast.py](weather_forecast.py) preko [app.py](app.py) poslužuje `GET /api/weather/forecast`. Izvor je Open-Meteo za Bjelovar u zoni `Europe/Zagreb`. Odgovor sadrži `days`, `current`, `updatedAt` i `stale`. Traži se osam uzastopnih datuma od T do T + 7. Odgovor sa sedam datuma ostaje upotrebljiv do T + 6. Detaljni sedmodnevni prikaz i dalje pokazuje prvih sedam dana.

| Skup podataka | Polja i jedinice |
|---|---|
| Dnevni zapis | `date`, `code`, `low` i `high` u °C, `rainChance` u postocima te `hours` |
| Satni zapis | `time`, `temp` i `feels` u °C, `wind` i `gust` u km/h, `direction` u stupnjevima, `humidity` i `rain` u postocima |
| Trenutačni zapis | Trenutačna očitanja, `code` i `daylight`. Vjerojatnost oborina preuzima se iz odgovarajućeg sata samo kad postoji jedan takav zapis. |

[V1Weather.svelte](frontend/src/overview/V1Weather.svelte) razlikuje današnje očitanje, prvi dostupni termin treninga za D i podne. Gumbi nude osam termina u razmacima od tri sata, od 00 do 21 h. Vraćanje na početni prikaz označeno je kao **Sada**, **Termin treninga** ili **Podne**. Za prošli dan ne prikazuju se današnja očitanja. Kartica uvijek prikazuje Bjelovar. Uvjeti uz stvarnu rutu provjeravaju se zasebno u analizi trčanja.

**Termin** u kartici Runna otvara lokalnu usporedbu za odabrani plan. [trainingV1Weather.ts](frontend/src/overview/trainingV1Weather.ts) nudi početke svakih 30 minuta od 05:00 do 22:00. Za danas izostavlja prošle početke, a za svaki dan isključuje probne termine koji bi prema duljoj procjeni završili u ponoć ili kasnije. Izvorna satnica ostaje dostupna i izvan tih ograničenja.

Za poznatu dulju procjenu `S` u sekundama prikazuju se početak, sredina nakon `round(S / 120)` minuta i kraj nakon `round(S / 60)` minuta. Bez trajanja se prikazuje samo početak. Za 15:30 traži se prognoza istoga datuma u 15:00, uz oznaku stvarnog sata prognoze. Ako izvorni trening prijeđe ponoć, svaka se točka traži na odgovarajući datum. Ako taj sat nedostaje ili se ponavlja pri promjeni sata, vrijednost se ostavlja nedostupnom. **Primijeni** pamti termin u otvorenoj kartici za taj plan. Za povratak se bira **Izvorni termin** pa **Primijeni**. Odbrojavanje, tjedan, samostalna vremenska kartica i izvorni plan zadržavaju svoje vrijednosti.

#### Svježina i oporavak od pogreške

[forecast.ts](frontend/src/overview/forecast.ts) vodi zajednički dohvat. Poslužitelj provjerava starost podataka nakon jednog sata i poništava prethodni dan u zagrebačku ponoć. Ako osvježavanje ne uspije, može vratiti zadnji rezultat istoga dana s oznakom `stale`. Bez upotrebljivog rezultata ruta odgovara s HTTP 503. Prikaz provjerava vidljivost Pregleda i vrijeme sljedećeg pokušaja, uz odgodu od pet minuta nakon pogreške ili zastarjelog odgovora.

[trainingV1Forecast.ts](frontend/src/overview/trainingV1Forecast.ts) dijeli stanje između prognoze i Runna kartice. **Osvježi prognozu** ponavlja HTTP zahtjev. Za povijesne datume i dane izvan dosega prognoze prikazuje se objašnjenje pokrivenosti.

### Provjere za održavanje

| Testovi | Što se provjerava |
|---|---|
| [overview-v1-training.spec.ts](tests/e2e/overview-v1-training.spec.ts) | Tri razdoblja, tipkovnica i granice dijaloga, T + 7, dionice, izolacija probnog termina, povezivanje, poništavanje, sukob revizije i otvaranje drugog trčanja s dugim ID-jem. |
| [overview-training-model.spec.ts](tests/e2e/overview-training-model.spec.ts) i [overview-run-analysis.spec.ts](tests/e2e/overview-run-analysis.spec.ts) | Odabir datuma i aktivnosti, valjanost ID-ja, arhivski i aktualni plan, ljetno računanje vremena i postojeći put do analize. |
| [Aktivni ulazi](tests/e2e/overview-v11-current.spec.ts) | Provjera starih URL-ova, odsutnosti starih modula i povratka s drugih tabova. Testovi predloška WeatherForecast pripadaju povijesnom sučelju. |
| [test_weather_forecast.py](tests/test_weather_forecast.py) | Sedam ili osam uzastopnih dana, valjane nule, neispravne vrijednosti, djelomična satna polja, ponovljeni sat, istek predmemorije i prijelaz u novi dan. |

Automatizirane provjere koriste i kontrolirane odgovore izvora. Dostupnost uputa, satnih podataka i poveznice na analizu za pojedini datum ovisi o stvarno uvezenim zapisima.

## Kalendar, revizije i ručno povezivanje

**Kalendar treninga** prikazuje što je Runna planirala, što je Garmin zabilježio i za koje treninge još treba provjeriti vezu. Kilometraža ostaje na datumu izvedbe. Povezivanje i poništavanje mijenjaju samo lokalnu usporedbu s planom. Aplikacija pritom čuva izvornu aktivnost i ne šalje izmjene u Garmin ili Runnu.

### Odabir razdoblja i dana

Polazište je datum u zaglavlju Pregleda. Oznaka **Danas** prati stvarni datum. **Odabir** označava drugi datum koji je korisnik otvorio.

| Kad je otvoren današnji dan | Za drugi odabrani datum D | Uključeni datumi |
| --- | --- | --- |
| Ovaj tjedan | Odabrani tjedan | Od ponedjeljka do nedjelje u tjednu koji sadrži D |
| Zadnjih 7 dana | 7 dana do datuma | Od D − 6 do D |
| Sljedećih 7 dana | 7 dana poslije | Od D + 1 do D + 7 |

- Odabir razdoblja, otvaranje kartice i listanje kroz sedam dana zadržavaju datum u zaglavlju. **Otvori cijeli dan** prebacuje cijeli Pregled na prikazani datum. Za već odabrani današnji ili prošli datum dostupan je **Tijek dana**.
- Kartica dana daje prednost oznaci **Provjeri** kad je veza nejasna ili poništena. Prikazuje trčanje, plan ili drugu aktivnost, primjerice bicikl ili šetnju. Oznaka **+N** broji dodatne aktivnosti bez saune. **Slobodno** zahtijeva dostupan raspored, izostanak plana i aktivnosti koje se broje te potpun izvor aktivnosti za protekle dane i danas. Budući dan nema očekivanu izvedbu. Praznina u izvoru dobiva oznaku **Bez zapisa** ili **Dio zapisa**.
- Detalj dana navodi zasebno svaki plan i svaku aktivnost. **Otvori trening** ili **Provjeri plan** otvara upravo odabranu reviziju. **Analiza trčanja** prenosi ID pojedinog trčanja u postojeći prikaz. Za druge aktivnosti s ID-jem dostupan je prikaz detalja.
- Mjerenja dana obuhvaćaju san, HRV, Body Battery i puls u mirovanju. Za današnji ili prošli datum sučelje prvo koristi učitane podatke, a po potrebi traži povijest samo tog dana. Prognoza se prikazuje prema dostupnosti i satnici. Mjerenja i prognoza dohvaćaju se odvojeno od tjednog API-ja.
- Tipka uz naslov otvara objašnjenje zbrojeva. Ako ponovno učitavanje ne uspije, prethodni raspored može ostati vidljiv uz upozorenje i gumb **Pokušaj ponovno**.

Izvedba se nalazi u [V1Week.svelte](frontend/src/overview/V1Week.svelte), [trainingV1Week.ts](frontend/src/overview/trainingV1Week.ts), [trainingV1.ts](frontend/src/overview/trainingV1.ts) i [V1Plan.svelte](frontend/src/overview/V1Plan.svelte).

### Izvori, povijest i potpunost podataka

Tjedni zahtjev čita lokalnu SQLite arhivu u jednoj transakciji. Novo čitanje kalendara samo po sebi ne pokreće sinkronizaciju s pružateljima. Uvoz obavlja [server.py](server.py), a snimke aktivnosti zapisuje [studio_analytics/health.py](studio_analytics/health.py).

**Runna.** Poslužitelj dohvaća iCalendar preko HTTPS-a, uključujući pretvorbu adrese `webcal`. Granice su 12 sekundi za mrežni zahtjev i 1 500 000 bajtova za sadržaj. Datum se računa u zoni `Europe/Zagreb`, a kad podaci za zonu nedostaju, koristi se lokalna zona računala. Cjelodnevni događaj ostaje na lokalnom datumu. Vrijeme s oznakom UTC ili prepoznatim `TZID` pretvara se u lokalno vrijeme. Nepoznat ili izostavljen `TZID` tumači se lokalno.

Sažetak nadzorne ploče zadržava najviše osam nadolazećih trčanja. Kalendar V1 pri uvozu dobiva i ostale pojedinačne događaje, uključujući prošle treninge do 365 dana unatrag. Adresa privatnog kalendara i interni podaci o cijelom uvozu izostavljeni su iz tjednog odgovora. Ako je dostupna, poveznica `runnaUrl` vodi na pojedinačni trening.

- Uvoz prepoznaje trčanje prema naslovu, opisu i kategorijama. Razlikuje ukupnu udaljenost od udaljenosti ponavljanja. Milje pretvara faktorom 1,609344. Izričiti ukupni iznos ima prednost. Kad intervalni opis sadrži više različitih udaljenosti, najveća je procjena ukupne udaljenosti. Samo jedno prepoznato ponavljanje ostaje zasebna vrijednost. Dodatno se može prihvatiti podudarna ukupna kilometraža iz završetka naslova i strukturiranog zaglavlja opisa s trajanjem.
- Raspon pokrivenosti počinje najranijim prihvaćenim datumom događaja ili današnjim datumom, ovisno o tome koji je raniji. Završava 13 dana nakon današnjeg datuma. Događaj izvan tog raspona može biti vidljiv bez potvrde da je cijeli dan pokriven.
- Ako potpuni raspored izostavi budući trening, aplikacija ga označava uklonjenim. Isto vrijedi za današnji cjelodnevni trening i trening čiji termin još nije prošao, osim kada ih potvrđuje izvještaj o izvedbi. Prošli dani i već započeti današnji termini ostaju u arhivi. Izričito otkazivanje ili promjena vrste u drugu aktivnost može ukloniti poznati termin po identitetu.
- Nepotpuni uvoz obrađuje čitljive događaje i čuva prethodno poznate termine koji nedostaju. Primjeri su izostavljen završetak kalendara, nečitljiv početak događaja i zakašnjela niža verzija. Nakon neuspjelog dohvata poslužitelj, ako je arhiva inicijalizirana, prethodno potpune današnje i buduće zapise označava zastarjelima.

**Kako se izbjegava dvostruko brojanje.** Runna može nakon izvedbe zamijeniti cjelodnevni termin zapisom s vremenom početka i sažetkom izvedbe. [overview_runna.py](studio_analytics/overview_runna.py) prepoznaje slijed oznaka `Summary`, `Distance`, `Time` i `Avg Pace` ili `Average Pace` na početku opisa. Takav izvještaj izostavlja se iz budućeg rasporeda i njegovih zbrojeva. Za povezivanje s arhivom koristi se isti lokalni datum i ujednačeni naslov bez završne oznake ukupne kilometraže.

- Pri jednoznačnom podudaranju prednost ima izvorni plan sa svojim ID-jem, revizijom, ciljem i planiranim trajanjem. Ako u arhivi nedostaju upute, prikaz može preuzeti tekst iz odjeljka `Description` do početka krugova `Laps`. Zabilježeni kilometri, vrijeme izvedbe i pojedinačni krugovi ne određuju cilj. Kada naslov izvornog plana dvaput izričito navodi istu udaljenost, njome se može dopuniti prazno polje cilja uz oznaku `distanceStatus=planned_title`.
- Ako izvorni termin nedostaje, prepoznatljive upute u izvještaju o izvedbi mogu se prikazati uz oznaku `planSource=completedInstructions`. U tom slučaju izostaju planirani početak i trajanje. Za kilometražu je potreban jednoznačan cilj iz naslova. Bez njega kilometraža ostaje nepoznata. Sam izvještaj bez prepoznatljivih uputa ne dodaje plan.
- Pri pokretanju i ponovnom uvozu aplikacija provjerava i ranije zapise V1. Može vratiti izostavljeni cjelodnevni termin bez zabilježene izmjene ili otkaza. Stvarna dva treninga istoga naziva ostaju zasebna. Pri nejasnom podudaranju odluka s izvještaja ne prenosi se na proizvoljan plan.
- Jednoznačna potvrda ili poništavanje s prethodno zasebno prikazanog izvještaja može se prenijeti na isti nepromijenjeni plan ako on nema aktivnu odluku. Povijest ostaje sačuvana. Aktivnost koja je u međuvremenu potvrđena drugdje ostaje uz tu potvrdu.

**Garmin.** Pri redovnom učitavanju arhiviranje aktivnosti obuhvaća odabrani datum i prethodna 364 dana. Tablica `activities` ažurira zapis prema `activity_id`. Bez izvornog ID-ja poslužitelj kao zamjenski ključ koristi SHA-256 datuma, naziva, sporta, udaljenosti i trajanja. Takav zapis može ući u zbroj, ali ručno povezivanje traži brojčani ID. Snimka iz `analytics_activity_snapshots` dopunjava osnovne podatke, a `analytics_activity_coverage` bilježi uspješnost po danu. Poslužitelj preskače zapisivanje snimke za zastarjeli odgovor ili odgovor bez novog čitanja izvora.

Kalendar izostavlja buduće aktivnosti, snimke čiji datum proturječi osnovnom zapisu i snimke starije od novijeg potpunog uvoza istog dana. Potonji slučaj omogućuje da uklonjena aktivnost nestane iz zbroja uz očuvanje arhive. Za stari zapis bez vremenske oznake snimke izostanak u novijem uvozu nije moguće pouzdano utvrditi.

| Vrijednost `planCoverage` ili `activityCoverage` | Značenje |
| --- | --- |
| `complete` | Uvoz potvrđuje pokrivenost dana. Dan bez zapisa može dati stvarnu nulu. |
| `partial` | Uvoz je nepotpun ili zapisi postoje bez potvrde pokrivenosti. |
| `missing` | Nema potvrde pokrivenosti ni dostupnih zapisa. |
| `stale` | Izvor je označen zastarjelim ili za današnji odnosno budući dan vremenska oznaka potpunog uvoza nije valjana ili je starija od jednog sata. Prošli dani ne zastarijevaju samo prolaskom vremena. |
| `future` | Samo aktivnosti nakon stvarnog današnjeg datuma. Za taj dan još se ne traži izvedba. |

### Identitet, revizije i SQLite

[overview_calendar.py](studio_analytics/overview_calendar.py) dodaje tri tablice u transakciji uz postojeću shemu `PRAGMA user_version = 21`. Pri prvom dodavanju na postojeću bazu V21 pokretanje predviđa prethodnu sigurnosnu kopiju. Postojeće tablice ostaju čitljive starijoj verziji aplikacije. Kad je povijest planova prazna, zapisi iz `runna_plan` čitaju se redoslijedom `last_seen`, `first_seen`, `event_key`. Taj prijenos sam po sebi ne potvrđuje pokrivenost dana.

| Tablica | Stupci i pravila |
| --- | --- |
| `overview_plan_history` | `plan_id`, `revision` kao primarni ključ, `day`, `payload`, `last_seen`, `current`, `removed`, `previous_km`, `changed`. Najviše jedna aktualna revizija po planu. Poseban indeks za dnevni dohvat aktualnih, neuklonjenih planova. |
| `overview_plan_coverage` | `day` kao primarni ključ, `fetched_at`, `complete`. Vrijednosti 1, 0 i −1 označavaju potpun, djelomičan i zastarjeli uvoz. |
| `overview_link_history` | `plan_id`, `revision` kao strani ključ, `activity_id`, `version`, `action`, `decided_at` u UTC-u, `current`. Primarni ključ čine revizija i verzija odluke. Jedinstveni indeksi dopuštaju jednu aktualnu odluku po planu i jednu aktualnu potvrdu po aktivnosti. |

1. U jednom iCalendar odgovoru identitet čine `UID` i `RECURRENCE-ID`. Prednost ima najviši `SEQUENCE`, a kod jednake vrijednosti posljednji zapis. Bez UID-a koriste se početak i naslov. U arhivi se `plan_id` računa kao SHA-256 identiteta, uz datum, početak i naslov za događaj bez UID-a.
2. Niži naknadni `SEQUENCE` ne vraća stariju definiciju u povijest V1. Ponovni uvoz iste definicije osvježava sadržaj i `last_seen` te zadržava ručnu odluku. Za usporedbu se koriste datum, početak, cjelodnevna oznaka, naslov, kilometraža i raspon trajanja. Opis se uspoređuje ako je prije postojao, a pojedinačno trajanje ako je prije postojalo i trening nije cjelodnevan.
3. Promjena definicije ili izričita promjena stanja uklanjanja otvara novu reviziju. Njezin SHA-256 uključuje identitet, prethodnu reviziju, podatke i stanje uklanjanja. Povratak na raniji sadržaj zato dobiva novu reviziju. Stara odluka ostaje u povijesti bez aktivne rezervacije. Izostanak iz potpunog rasporeda posebno označava postojeći redak uklonjenim i deaktivira odluku.
4. Odgovor izlaže samo aktualne, neuklonjene planove. `changed` i `previousKm` opisuju promjenu. `archived` znači da je datum treninga prošao ili da je posljednji put viđen prije današnjeg dana. Lokalna odluka moguća je i za arhivirani trening do uključivo danas.

### Kako se povezuju plan i izvedba

[overview_week.py](studio_analytics/overview_week.py) za sedam vidljivih datuma čita još po jedan dan sa svake strane. Taj dodatni raspon služi izboru trčanja oko ponoći i pomaknutih termina. Za automatsko i ručno povezivanje trčanje mora imati tekstualni ID od 1 do 20 znamenaka. Tjedni zbroj uključuje i trčanja sa zamjenskim ključem. Ručno potvrđeni ID-jevi rezervirani su u cijeloj arhivi.

| Stanje `link.state` | Što se dogodilo i što korisnik može učiniti |
| --- | --- |
| `none` | Nema dodijeljenog trčanja. Može se pojaviti izbor sa susjednog dana. Sama blizina datuma ne traži provjeru. |
| `matched` | Sustav je automatski pronašao nedvosmislen par. Korisnik ga može poništiti. |
| `confirmed` | Korisnik je potvrdio vezu za tu reviziju. Za odabir drugog trčanja prvo poništava postojeću vezu. |
| `needsReview` | Postoji slobodno trčanje istog dana bez sigurnog para, ranije potvrđeno trčanje ostalo je uz pomaknuti plan ili potvrđena aktivnost više nije dostupna unutar dopuštenog raspona. |
| `revoked` | Korisnik je poništio vezu. Ista se revizija više ne uparuje automatski. Moguće je ponovno potvrditi slobodno trčanje. |

**Automatsko povezivanje** zahtijeva potpunu pokrivenost obaju izvora tog dana. Uzima nepromijenjene planove bez ručne odluke i slobodna trčanja istog datuma. Obje udaljenosti moraju biti pozitivne. Najveća dopuštena razlika iznosi 1 km ili 25 % planirane udaljenosti, ovisno o tome što je veće. Plan i trčanje moraju jedno drugome biti jedinstveni najbliži izbor po udaljenosti. Izjednačenje na vrhu ostavlja vezu za provjeru. Početak, tempo i naziv ne razrješavaju izjednačenje. Automatski par ponovno se računa pri čitanju.

**Ručni odabir** dopušta slobodno trčanje istog, prethodnog ili sljedećeg dana, uključujući odstupanja izvan automatske tolerancije. Korisnik u treningu odabire aktivnost pa pritisne **Poveži trčanje s planom**. **Poništi povezivanje** čuva aktivnost i oslobađa rezervaciju. Nakon uspješnog spremanja kalendar preuzima odgovor poslužitelja, odbacuje ranije učitana razdoblja i po potrebi učitava aktivno razdoblje i tjedan zaglavlja. Time se isti izbor prenosi u dnevni sažetak i ostale preglede.

### Tjedni zbrojevi

| Prikaz i polje | Pravilo |
| --- | --- |
| Planirano · `plannedKm` | Zbroj svih udaljenosti planova u sedam dana, uz potpun raspored i poznatu udaljenost svakog plana. Bez tih uvjeta vraća se `null`. |
| Otrčano · `actualKm` | Zbroj poznatih metara svih trčanja prema stvarnom datumu, podijeljen s 1 000. Obuhvaća i nepovezana trčanja. |
| Preostalo · `remainingKm` | Za svaki plan zasebno računa se `max(0, cilj − povezani metri)`. Plan u stanju `none` ima nula dodijeljenih metara. Višak jednoga treninga ne pokriva manjak drugoga. |
| Trčanja po planu · `completed` i `planned` | Broji pojedinačne planove, uključujući više planova u jednom danu. Plan je dovršen kada povezana udaljenost dosegne cilj. Potvrđena veza s kraćim trčanjem sama po sebi ne dovršava plan. Broj planova traži potpuni raspored. Bez planova omjer se prikazuje crticom. |
| Sve aktivnosti · `seconds` | Za svaku aktivnost osim saune prednost ima pozitivno `elapsedSeconds`, a zatim `durationSeconds`. Zbrajaju se poznata trajanja svih sportova. Ukupne sekunde zaokružuju se na cijeli broj. |
| Nepotpuni zbroj · `partial` | Označava da se usporedba ne može dovršiti ili da nedostaje trajanje neke aktivnosti. Poznati dio izvedbe i vremena može ostati vidljiv. |

**Preostalo** i broj dovršenih planova ostaju nepoznati ako nedostaje pokrivenost plana ili izvedbe za protekle dane i danas, ako nije poznata potrebna kilometraža ili postoji veza u stanju `needsReview` ili `revoked`. Raspored mora biti potpun i za buduće dane u odabranom rasponu. Za razdoblje u cijelosti u budućnosti otrčano i trajanje ostaju nepoznati. Potpuno pokriveno proteklo razdoblje bez aktivnosti daje nulu. Udaljenosti API zaokružuje do šest decimalnih mjesta, a tjedna kartica prikazuje do dva.

**Primjer iz testova.** Planovi su 5, 6 i 10 km. Otrčano je 5,12, 6,26 i 7,22 km, ukupno 18,60 km. Prije potvrde veze za izmijenjeni posljednji plan preostala udaljenost je nepoznata. Nakon potvrde dovršena su dva od tri plana i preostaje 2,78 km. Poništavanje vraća oznaku za provjeru, a otrčano ostaje 18,60 km.

### API i obrada pogrešaka

FastAPI registrira rute kroz [studio_analytics/routes.py](studio_analytics/routes.py) i [app.py](app.py). Tipovi, provjera sedam uzastopnih datuma i pozivi iz preglednika nalaze se u [weekApi.ts](frontend/src/overview/weekApi.ts). Obje rute pri uspjehu vraćaju HTTP 200 s cijelim tjednom i zaglavljem `Cache-Control: no-store`.

**GET `/api/analytics/overview-week?start=YYYY-MM-DD`** prima prvi lokalni datum raspona, s početnom godinom od 1900. do 2199. uključivo. Zadnji datum je početni datum uvećan za šest kalendarskih dana.

| Objekt odgovora | Polja |
| --- | --- |
| Tjedan | `ok`, `start`, `end`, `today`, `days` od točno sedam elemenata, `totals` prema gornjoj tablici |
| Dan | `date`, `plans`, `activities`, `planCoverage`, `activityCoverage` |
| Plan | `id`, `revision`, `date`, `start`, `allDay`, `title`, `description`, `distanceKm`, `intervalDistanceKm`, `distanceStatus`, opcionalni `planSource`, `durationRangeSeconds`, `durationSeconds`, `runnaUrl`, `lastSeen`, `archived`, `changed`, `previousKm`, `link` |
| Veza | `state`, `activityId`, `version`, `candidates` kao popis ID-jeva i `associated` kao aktivnosti sa susjednih datuma. Susjedne aktivnosti ne ulaze u zbroj datuma plana. |
| Aktivnost | `id`, `date` s dostupnom satnicom, `name`, `type`, `isRun`, `isSauna`, `distanceMeters`, `durationSeconds`, `elapsedSeconds`, `paceSecondsPerKm`, `avgHeartRate`, `trainingLoad`, `elevationGain`, `averagePower`, `calories`. Poslužitelj šalje i `averageSpeedMps` te `averageCadence`, koje trenutačni tip `WeekActivity` ne navodi. |

**POST `/api/analytics/overview-links`** prihvaća JSON s točno šest polja. `start` je početak prikazanog razdoblja, `planId` i `revision` su po 64 mala heksadecimalna znaka, `activityId` je niz od 1 do 20 znamenaka, `action` je `confirm` ili `revoke`, a `expectedVersion` je cijeli broj iz `link.version` od 0 do 2 147 483 647. ID aktivnosti ostaje tekst cijelim putem, čime se čuvaju i vrijednosti dulje od sigurnog raspona JavaScript brojeva.

Poslužitelj pod `BEGIN IMMEDIATE` ponovno čita razdoblje i provjerava reviziju, kandidata i verziju odluke. Prihvaćena odluka povećava verziju za jedan. Ponavljanje istog zahtjeva nakon izgubljenog odgovora vraća aktualni tjedan ako je ta odluka još posljednja za istu reviziju, aktivnost i radnju.

- **HTTP 409** označava promjenu plana ili odluke, nedopuštenu aktivnost, plan izvan raspona, budući plan ili nevaljano poništavanje. Korisnik treba osvježiti raspored i ponovno provjeriti izbor.
- **HTTP 422** označava neispravan datum, oblik identifikatora, radnju, verziju ili dodatna polja. Aplikacija vraća `ok=false` i `error`, a kod pogreške validacije zahtjeva i `details`.
- **Prekid veze ili neprepoznat odgovor** ostavlja spremanje nepotvrđenim. Sučelje nudi **Osvježi raspored**. Dok traje slanje, onemogućeno je ponovno slanje iz istog prikaza.

### Ograničenja i provjere

- Ako za dan nema uvezenog plana ni potvrde potpunosti, prikaz treninga može privremeno ponuditi upute iz postojećeg sažetka ili arhive. Za trajno povezivanje potreban je plan s identitetom i revizijom iz tjednog API-ja.
- Uvoz prepoznaje dostavljene pojedinačne događaje i njihove `RECURRENCE-ID` oznake. Samostalno proširenje pravila `RRULE` nije implementirano. Promjena datuma ili naslova bez stabilnog UID-a može izgledati kao novi trening. Procjenu ukupne udaljenosti intervala vrijedi provjeriti u izvornim uputama.
- Jedna potvrda povezuje jedan plan s jednom aktivnošću. Spajanje dvaju Garmin zapisa u izvedbu jednog plana, dijeljenje iste aktivnosti među planovima i ručno povezivanje izvan susjednih datuma zasad nisu podržani.
- Oznaka dovršenosti provjerava kilometražu. Sama po sebi ne govori jesu li odrađene sve faze, tempo ili ciljano trajanje. Za detalje služi **Analiza trčanja**.
- [27 testova tjednog API-ja i arhive](tests/test_overview_week.py) obuhvaća kalendarske granice i promjene sata, više sportova i treninga, razlikovanje izvještaja o izvedbi od izvornog plana, ponovni uvoz i oporavak ranijih odluka, uklanjanje zastarjelih zapisa, promjene i otkazivanja plana, dug ID, konkurentne potvrde, ponovljeno slanje, poništavanje, povezivanje preko granice tjedna te prijenos stare arhive uz sigurnosnu kopiju.
- [Pet scenarija u pregledniku](tests/e2e/overview-v1-training.spec.ts) provjerava navigaciju tipkovnicom, očuvanje datuma, odabir plana i faza, prognozu, ručnu potvrdu i poništavanje kroz razdoblja, ponovni pokušaj, izmijenjenu reviziju i otvaranje upravo drugog trčanja u Analizi.

## Mjerenja kroz dan i povijest

**Dnevni sažetak** odgovara na pitanje što je zadnje zabilježeno. **Tijek dana** prikazuje kada je pojedini uzorak izmjeren i koji su se događaji odvijali u blizini tog vremena. **Mjerenja dana** prikazuju dnevne vrijednosti, faze sna i pokrivenost zona pulsa. Za budući datum aplikacija izostavlja pokazatelje i graf mjerenja. Na mjestu Tijek dana prikazuje Raspored dana iz Runne.

### Pokazatelji i njihovi izvori

U postavkama Pregleda moguće je izabrati i poredati jedan do četiri pokazatelja. Početni odabir čine san, Body Battery, noćni HRV i puls u mirovanju. Svaki pokazatelj otvara detalje i kad mjerenje izostane. Tako se uz prazan današnji zapis još uvijek može pogledati povijest prethodnih dana.

Dnevni podaci dolaze iz `GET /api/dashboard?date=YYYY-MM-DD`. Putanje u tablici odnose se na objekt `normalized`. Nazivi u zadnjem stupcu odgovaraju parametru `metrics` arhive.

| Pokazatelj i ključ | Odakle dolazi prikazana vrijednost | Što se može otvoriti |
|---|---|---|
| San · `sleep` | `sleep.totalSeconds`, zatim `sleep.history[]` za isti datum. Ocjena dolazi iz `score`. | Trajanje, ocjena, buđenje, duboki san, REM i lagani san. Povijest `sleepSeconds`. |
| Body Battery · `bb` | Zadnja valjana razina iz `recovery.bodyBatteryHistory.points[].level`. Ako nedostaje, može se prikazati dnevni podatak iz `dailySummary.bodyBatteryLatest`. Stariji odgovor bez povijesti može sadržavati `recovery.bodyBattery`. | Uzorci dana na fiksnoj ljestvici 0–100 u Tijeku dana, raspon izmjerenih vrijednosti i skok na graf. Povijest `bodyBattery`. |
| Noćni HRV · `hrv` | `recovery.hrvLastNight` u ms | Usporedba s osobnom bazom, san i puls u mirovanju. Povijest `hrv`. |
| Puls u mirovanju · `rhr` | `recovery.restingHeartRate`, zatim `dailySummary.summaryRestingHeartRate` u bpm | Usporedba s osobnom bazom, san i noćni HRV. Povijest `restingHeartRate`. |
| Zadnji puls · `hr` | Zadnji valjani `recovery.heartRateHistory.points[].value` u bpm | Vrijeme, minimum, maksimum, broj valjanih uzoraka i skok na puls u Tijeku dana. |
| Stres · `stress` | Zadnji valjani `recovery.stressHistory.points[].value` na skali 0–100 | Vrijeme, minimum, maksimum, broj valjanih uzoraka i skok na stres u Tijeku dana. |
| Koraci · `steps` | Model kretanja `Snapshot.movement.steps` i `stepGoal` | Ostvareno, preostalo do cilja i skok na Aktivnost i ciljeve. |

**Zašto se prikaz stresa može razlikovati?** Na traci se vidi zadnji uzorak. U podkartici Oporavak prikazuje se dnevni sažetak `recovery.stressLevel`. Puls u mirovanju također je zaseban dnevni podatak. Vrijeme uz svaki uzorak govori kada je izmjeren. Izvor ima zasebno vrijeme dohvata `fetchedAt`.

Mali graf zahtijeva barem dvije valjane vrijednosti i dostupnu trenutačnu vrijednost. Za san, HRV i puls u mirovanju koristi sedam dana iz dnevnog odgovora. Za Body Battery, puls i stres koristi uzorke odabranog dana. Koraci imaju broj i cilj. Mali graf ne pokreće dodatni zahtjev arhivi.

Izvedba se nalazi u [V1Signals.svelte](frontend/src/overview/V1Signals.svelte), [signalsV1.ts](frontend/src/overview/signalsV1.ts), [overviewHealth.ts](frontend/src/lib/overviewHealth.ts) i [overviewActivity.ts](frontend/src/lib/overviewActivity.ts).

### Kako nastaju vremenski nizovi

[Poslužitelj](server.py) u `normalize_recovery` koristi već dohvaćene Garminove odgovore. [Normalizacija pulsa, stresa i granica sna](studio_analytics/overview_series.py) obrađuje nizove, opise stupaca i pojedinačne objekte. Nema dodatnog poziva Garminu za svako pomicanje pokazivača.

| Objekt u `normalized.recovery` | Izvor i ulaz | Važna polja odgovora |
|---|---|---|
| `heartRateHistory` | `heartRate`, polja `heartRateValuesArray` ili `heartRateValues` | `date`, `source`, `unit`, `points[]`, `sampleCount`, `latestTime`, `latestValue`, `minValue`, `maxValue`, `freshness`, `fetchedAt`, `partial` |
| `stressHistory` | `bodyBatteryIntraday`, polja `stressValuesArray` ili `stressValues` | Ista struktura kao za puls. Točka sadrži `timestamp`, `time` i `value`. |
| `bodyBatteryHistory` | `bodyBattery` i `bodyBatteryIntraday`, polje `bodyBatteryValuesArray` | `date`, `latestSource`, `points[]` s poljem `level`, `sampleCount`, `startTime`, `latestTime`, `startLevel`, `latestLevel`, `minLevel`, `maxLevel`, `freshness` i `fetchedAt` |

- Vrijeme u `timestamp` izraženo je u milisekundama od epohe Unix. Poslužitelj prihvaća i starije zapise u sekundama. `time` je lokalno vrijeme u obliku `HH:mm`.
- Nizovi pulsa i stresa bez opisa stupaca koriste par vremena i vrijednosti. Ako izvor pošalje proturječne ili nepotpune opise, normalizacija izostavlja taj niz. Za puls vrijedi `0 < vrijednost ≤ 300`, za stres `0 ≤ vrijednost ≤ 100`. Nevaljana vrijednost s valjanim vremenom ostaje `null`. U `sampleCount` ulaze samo valjane vrijednosti.
- Za Body Battery dopuštena je razina 0–100. Detaljni izvor traži opis stupaca i status `MEASURED`. Pri istom vremenu njegova izmjerena razina ima prednost nad osnovnim izvorom. Nevaljani redovi Body Battery otpadaju prije crtanja. Prekid je tada prepoznatljiv po razmaku između preostalih točaka.
- Svaka serija mora pripadati odabranom datumu. Izričiti `ok=false`, `configured=false`, `count=0` ili `freshness=unavailable` odgovarajućeg izvora isključuju seriju. Oznake `partial` i `stale` zadržavaju dostupna mjerenja uz upozorenje. Za spojenu seriju Body Battery provjera izvora prati `latestSource`. Pojedinačne točke nemaju zasebnu oznaku svježine.
- Duplikati se spajaju po vremenskoj oznaci. Zadnja valjana vrijednost za isti trenutak ima prednost. Nula stresa ostaje nula. Nedostupna vrijednost prikazuje se crticom.

### Čitanje grafa Tijek dana

[Graf u komponenti V1Flow](frontend/src/overview/V1Flow.svelte) koristi SVG i zajedničku vremensku os od jedne zagrebačke ponoći do sljedeće. Zapis točno u sljedeću ponoć pripada sljedećem danu. U zoni `Europe/Zagreb` dan promjene sata može trajati 23 ili 25 sati. Oznake 00, 06, 12, 18 i 24 h prate proteklo vrijeme. Kad se lokalni sat ponavlja, prikaz navodi i pomak od UTC-a. Bez vremenske oznake prihvaća se samo jednoznačno lokalno vrijeme.

Početno je uključena prva dostupna serija redom Body Battery, puls i stres. Moguće je prikazati sve tri. Zadnja uključena ostaje vidljiva. Ljestvica pulsa ide od nule do najmanje 180 bpm, odnosno do većeg maksimuma zaokruženog naviše na višekratnik od 20. Druge dvije serije imaju ljestvicu 0–100. Graf povijesti Body Battery prilagođava prikaz izmjerenom minimumu i maksimumu. Dodaje 22 % raspona, najmanje dvije jedinice, unutar granica od 0 do 100. U kompaktnom prikazu vremenski nizovi zadržavaju satnicu ispod vrijednosti. Satnice su dostupne na gumbima Tijek dana i u detaljima pokazatelja.

**Zajednički pokazivač** bira najbliži trenutak u kojem barem jedna od dostupnih serija ima valjano mjerenje. Pri jednakom razmaku bira ranije vrijeme. Na početku i nakon povratka na zadnja mjerenja svaki pokazatelj prikazuje vlastitu posljednju vrijednost uz pripadajući sat. Zajedničko vrijeme primjenjuje se nakon ručnog odabira. Tada pojedine serije mogu ostati prazne.

Za svaku seriju zasebno vrijede sljedeća pravila.

1. Uredi razmake između susjednih vremenskih oznaka po veličini. Za uobičajeni razmak `c` odaberi srednji element, odnosno viši od dva srednja.
2. Prekini liniju na `null` ili kad razmak prijeđe `min(15 min, max(1 min, 1,6 × c))`. Bez procjene razmaka granica je 15 minuta. Izdvojeni uzorak ostaje točka.
3. Pri očitanju pokaži najbliži zapis samo ako je valjan i udaljen najviše `min(7,5 min, c / 2)`. Za jedini uzorak traži se isti trenutak. Ako je najbliži red prazan, očitanje ostaje prazno. Kod različitih vremena vidi se i vrijeme same vrijednosti.

Pokazivač se pomiče pritiskom, povlačenjem ili tipkovnicom. Strelice pomiču odabir za jedan zapis. `Home` i `End` vode na krajeve. `Page Up` i `Page Down` pomiču ga za četiri zapisa u Tijeku dana, odnosno sedam u dijalogu povijesti. Tipke grafa zadržavaju odabrani datum.

### Događaji i usporedba aktivnosti

[Događaji](frontend/src/overview/signalsV1Events.ts) se spajaju iz sna, [aktivnosti](frontend/src/lib/overviewTraining.ts) i `events[]` odgovora `GET /api/journal?date=YYYY-MM-DD` za isti dan. Popis se može filtrirati prema skupinama **Sve**, **Aktivnosti**, **Odmor**, **Dnevnik** i **Unosi**. Zapisi bez vremena prikazuju se na kraju popisa. Na graf se mogu dodati oznake skupina koje imaju poznato vrijeme.

- Za san se u popisu koristi buđenje. `normalized.sleep.startAt` i `endAt` traže oba vremenska podatka, buđenje odabranog dana i pozitivan interval do 25 sati. Prednost imaju Garminove oznake GMT. Lokalna vremena prihvaćaju se kad su jednoznačna. Graf prikazuje dio sna od ponoći, a opis zadržava ukupno zabilježeno trajanje.
- Za aktivnost početak dolazi iz `activity.date`. Za završetak se dodaje `elapsedSeconds` ili, kad taj podatak nedostaje, `durationSeconds`. Trajanje za izračun završetka mora biti pozitivno i najviše 86 400 sekundi. Sauna je u skupini Odmor.
- Događaji dnevnika koriste `id`, `date`, `time`, `category`, `impact` i `note`. Oporavak i sauna pripadaju odmoru, a kofein i alkohol unosima. Vrijeme spremanja obroka i ukupna dnevna voda ne određuju vrijeme konzumacije. Za obroke, vodu i suplemente ostaje postojeći tab Prehrana.

| Odabir u detalju aktivnosti | Koje mjerenje prikazuje |
|---|---|
| Prije | Posljednji raspoloživi trenutak u 30 minuta prije početka, bez samog početka. |
| Tijekom | Trenutak najbliži sredini aktivnosti između početka i završetka, uključujući obje granice. |
| Poslije | Prvi raspoloživi trenutak u 30 minuta nakon završetka, bez samog završetka. |

Svaki stupac prikazuje pojedinačne uzorke. Za pojedini pokazatelj uzorak dodatno mora ostati u granicama tog stupca. Zabilježeni prosjek pulsa aktivnosti navodi se zasebno. Za događaj s jednom vremenskom oznakom traži se najbliže mjerenje unutar 30 minuta u oba smjera. Pretraga je ograničena na podatke odabranog dana. Kada nema odgovarajućeg mjerenja, ostaje opis događaja.

Trčanje s valjanim identifikatorom otvara `#run-analysis`. [Analiza trčanja](frontend/src/analytics/RunAnalysis.svelte) nudi povratak na `#day-flow` za odgovarajući datum i ID. Druge aktivnosti s potvrđenim ID-om otvaraju `#activity-details`. Veza se zadržava i kad više aktivnosti ima isti naziv. Sučelje koristi događaj `overview:jump` s poljima `key=tijek`, `activityId` ili `metric`. Događaj `overview:indicator` prima `key` i po potrebi `days`.

### Mjerenja i trendovi kroz 1, 7, 28 ili 90 dana

Razdoblje završava odabranim datumom `D`. Za `N` dana početak je `D − (N − 1)`. Početno razdoblje dolazi iz profila zaslona ili izravnog prečaca. Promjena pokazatelja unutar dijaloga zadržava razdoblje. Promjena razdoblja u dijalogu vrijedi do zatvaranja i ne mijenja profil.

U prikazu jednog dana Body Battery koristi stvarni razmak od prvog do posljednjeg zapisa te početno označava posljednje valjano mjerenje. Višednevni graf koristi jedan red za svaki kalendarski dan. Za Body Battery prikazuje zadnju dostupnu dnevnu vrijednost. Sat očitanja može se razlikovati među danima. Prazni dani prekidaju liniju i ostaju dostupni za odabir. Prosjek i broj dana s podacima računaju se samo iz valjanih vrijednosti.

[Pravila spajanja povijesti](frontend/src/overview/signalsV1History.ts) primjenjuju se na isti pokazatelj i točan raspon.

1. Prvo se uzimaju raspoložive vrijednosti iz `normalized.recoveryTrends`.
2. Lokalna arhiva popunjava prazne dane. Za prethodni dan s dvije vrijednosti arhiva ima prednost kad je `rows[].observations[metric].fetchedAt` s navedenom vremenskom zonom jednako ili novije od `dashboard.generatedAt`. Time je vidljiva i ispravka dohvaćena nakon otvaranja Pregleda. Stariji arhivski zapis ostaje pričuvna vrijednost.
3. Za datum `D` prednost ima mjerenje otvorenog dana. Samo višednevni prikaz može za njega uzeti vrijednost iz dnevnih nizova ako izravno mjerenje izostaje.

#### Arhiva, dopuna i pogreške

| Poziv | Ponašanje |
|---|---|
| `GET /api/analytics/health?start=YYYY-MM-DD&end=YYYY-MM-DD&metrics=hrv` | Čita lokalnu arhivu. Dnevni odgovor sadrži `rows[].date`, vrijednost traženog polja i pohranjen izvor i vrijeme u `observations`. `coverage[metric]` opisuje raspoloživost. API prima najviše 365 dana. Brzi dijalog Pregleda nudi najviše 90 dana. |
| `POST /api/analytics/health/fetch` | Gumb **Dopuni povijest** pokreće provjeru arhive i zatim zahtjeve Garminu za `start`, `end` i `metrics` s jednim odabranim poljem. Svaki zahtjev pokriva najviše 14 uzastopnih dana od prvog još neobrađenog datuma. Može uključiti i već osvježene dane između praznina. Nakon svakog bloka sučelje ponovno čita arhivu. |

`coverage[metric].days` broji dane s vrijednošću. `fetchedDays` broji dane s uspješnim statusom izvora. `missingDates` navodi dane bez uspješnog dohvata ili s dohvatom starijim od 300 sekundi za danas, odnosno 86 400 sekundi za ranije dane. Prethodna izmjerena vrijednost može ostati vidljiva i kad je datum na tom popisu. Uspješna provjera izvora također može završiti bez mjerenja.

- API odbija budući završetak, obrnut ili predug raspon te nepodržane ili ponovljene pokazatelje odgovorom HTTP 422.
- Sučelje odbacuje odgovor za drugi raspon, nevaljan popis redaka ili nevaljan popis datuma dopune. Kod pogreške ostaju dostupni podaci i gumb **Pokušaj ponovno**.
- `rateLimited`, neuspjeli izvor ili djelomični odgovor zaustavljaju daljnje blokove uz poruku. Skriven dokument zaustavlja pokretanje novog bloka. Promjena pokazatelja, razdoblja ili zatvaranje dijaloga prekida aktivan klijentski zahtjev putem `AbortController`.
- Funkcije [analyticsApi.ts](frontend/src/lib/analyticsApi.ts) pozivaju [FastAPI rute](studio_analytics/routes.py). [Arhiva mjerenja](studio_analytics/health.py) u SQLiteu zasebno vodi `health_observations` za vrijednosti i `health_fetches` za pokušaje dohvata.

### Osobna baza

[Izračun osobne baze](studio_analytics/baseline.py) koristi prethodnih 28 kalendarskih dana, od `D − 28` do `D − 1` uključivo. Za svaki pokazatelj treba najmanje sedam različitih dana s valjanim vrijednostima. Isti se datum broji jednom. Proturječna mjerenja za isti datum bez podatka o redoslijedu izmjena izostavljaju se iz izračuna.

`normalized.personalRecoveryBaseline` sadrži `sleep`, `hrv` i `restingHeartRate`. San se temelji na `sleep.history[].totalSeconds`, a HRV i puls u mirovanju na dnevnim trendovima. Poslužitelj izračunava medijan `median28d` i osobni raspon `typical` od 25. do 75. percentila linearnom interpolacijom na položaju `(n − 1) × p`. Metoda je označena kao `prior28-median-q7-v1`.

Sučelje provjerava `date`, `windowStart`, `windowEnd`, `sampleStatus`, `sampleDays` i redoslijed granica oko medijana. Uz graf su datum baze i broj valjanih dana. Usporedba ostaje vezana uz datum `D`, čak i kada se pokazivač pomakne na stariju točku ili se promijeni razdoblje. Dopuna arhive sama ne preračunava bazu u već otvorenom dnevnom odgovoru. Za Body Battery, zadnji puls, stres i korake ovaj model nema odgovarajuću osobnu bazu. Ti pokazatelji nemaju prikazan osobni raspon.

### Podkartice Mjerenja dana

[Komponenta Measurements](frontend/src/overview/Measurements.svelte) povezuje sažetak s detaljima oporavka unutar Pregleda.

- **San** prikazuje duboki san, REM, lagani san, budnost, drijemanje i prosječni puls u snu. Obojena traka zahtijeva podatke za sve četiri faze. Prečac Trend sna otvara sedam dana.
- **Oporavak** uključuje HRV, puls u mirovanju, Body Battery, dnevni stres, vrijeme u odmoru, SpO₂ i disanje tijekom noći i dana, najniži i najviši puls te odstupanje temperature kože. Povijest HRV-a otvara 28 dana.
- **Kretanje** uključuje korake, aktivnu potrošnju, sedmodnevni intenzitet, procjenu gubitka znojem, katove, punjenje i potrošnju Body Battery te posljednji datirani VO₂ max. Tijek energije otvara Body Battery.
- **Zone pulsa** prikazuju vrijeme trčanja u Z1–Z5 za odabrani dan ili sedam dana. `normalized.overviewZones` sadrži `date`, `dayRuns`, `runs` i `zones[]`. Za pojedinu zonu `daySeconds` i `seconds` daju trajanje, a `dayCovered` i `covered` broj obuhvaćenih trčanja. Nepotpuna pokrivenost označuje se uz rezultat. Udio koristi zbroj raspoloživog vremena. Nula potvrđenih trčanja ima zasebnu poruku. Ako cijeli objekt izostane, stariji `training.heartRateZones7d` može dati samo djelomičan tjedni prikaz. Trenutačni pragovi `heartRateZones.floors` prikazuju se samo za danas.

### Provjere mjerenja

- [Normalizacija i vremenske oznake](tests/test_overview_series.py), [Body Battery](tests/test_body_battery.py) i [osobna baza](tests/test_personal_reference.py) pokrivaju ulazne formate, granične vrijednosti, datume i izračune.
- [Dnevna mjerenja](tests/test_overview_measurements.py), [zone pulsa](tests/test_overview_zones.py) i [model na klijentu](tests/e2e/overview-health.spec.ts) provjeravaju izvore, pokrivenost i razliku između nule i izostanka podatka.
- [Testovi Pregleda V1](tests/e2e/overview-v1-signals.spec.ts) obuhvaćaju promjenu sata, praznine, starost zapisa, promjenu profila pri nedostupnoj pohrani, dopunu povijesti na širini 320 px, upravljanje tipkovnicom te odlazak u analizu i povratak između trčanja istog naziva s različitim identifikatorima. Testni podaci provjeravaju ponašanje aplikacije. Stvarna pokrivenost ovisi o dostupnosti pojedinog izvora i datuma.

## Prilagodba i dostupnost

[Postavke](frontend/src/overview/V1Preferences.svelte) rade nad privremenom kopijom rasporeda. [Model postavki](frontend/src/overview/presentation.ts) provjerava vrijednosti, uklanja duplikate, ograničava broj pokazatelja te vraća kartice koje nedostaju u starijem zapisu.

| Postavka | Početno stanje i djelovanje |
|---|---|
| Profil | `mobile` do 999 px i `desktop` od 1000 px. Uređivanje obaju profila moguće je iz istog dijaloga. `matchMedia` prati promjenu širine. |
| Kartice | Osam ključeva u redoslijedu `sazetak`, `trening`, `tjedan`, `tijek`, `ciljevi`, `mjerenja`, `vrijeme`, `opterecenje`. Strelice rade i tipkovnicom. Na računalu je dostupno povlačenje. |
| Pokazatelji | Od jednog do četiri. Zadani su san, Body Battery, noćni HRV i puls u mirovanju. Zamjene su koraci, stres i zadnji puls. Za peti je potrebno najprije isključiti jedan postojeći. |
| Prikaz | Prošireno ili kompaktno, početni raspon 1, 7, 28 ili 90 dana, pamćenje sklopljenih kartica, sklapanje prečaca i smanjenje animacija. Početno se pamte sklopljene kartice i otvara prikaz jednog dana. |
| Spremanje | Spremi potvrđuje promjene. Zatvaranje bez spremanja ostavlja prethodni izbor. Vrati zadano mijenja uređivani profil u skici i zahtijeva Spremi. |
| Skriveno, sklopljeno, nedostupno | Skriveno se može privremeno pokazati kroz Više. Sklopljena kartica ostaje na mjestu s vidljivim naslovom. Budući datum izostavlja današnje zdravstvene kartice. Ako nijedna dostupna kartica ne ostane vidljiva, prikaz zadržava ulaz u prilagodbu. |

Ključ je `performance-studio.overview.v1.layout` u `localStorage`. Svaki profil sadrži `order`, `hidden`, `metrics`, `density`, `days`, `folded`, `collapsed`, `remember` i `reduce`. Zapis ne uključuje iznose mjerenja, dnevnik ili identifikatore treninga. Ako pohrana nije dostupna, prikaz upozorava i čuva profil u memoriji tijekom promjene datuma u istom dokumentu. Nova kartica, drugi preglednik, druga adresa poslužitelja ili drugi uređaj mogu imati drukčiji raspored.

Otvaranje izvornog HTML dijaloga premješta fokus na dostupne kontrole. Escape omogućuje izlazak, osim dok traje čuvanje zapisa. U WebKitu se pri kliku prije otvaranja dijaloga postavlja početni fokus na pritisnuti gumb. Kartice koriste `aria-expanded` i `aria-controls`, izbori `aria-pressed` ili prekidače, a poruke stanja `role=status`. Grafovi imaju tekstualne vrijednosti i odabir tipkovnicom. CSS podržava `prefers-reduced-motion`. U [reviziji](PREGLED_V1_REVIZIJA.md) je odvojen opseg automatiziranih provjera od preostalih ručnih provjera pristupačnosti.

## Tehnologije i tok izvršavanja

### Verzije u provjerenom razvojnom okruženju

| Dio | Očitana verzija | Kako provjeriti |
|---|---|---|
| Izvršavanje i paketi | Node.js 24.24.0, pnpm 11.25.0 | `node --version` i `pnpm --version` |
| Komponente i izgradnja | Svelte 5.57.3, Vite 8.3.5, Svelte dodatak za Vite 7.3.1, TypeScript 6.0.3, svelte-check 4.7.7, tipovi za Node 26.6.6 | `pnpm list --depth 0` |
| Testovi i dodatne biblioteke | Playwright Test 1.64.1, ECharts 6.1.0, ZXing Browser 0.2.1 | `pnpm list --depth 0`. ZXing je ovisnost šire aplikacije. Pregled V1 ne uvodi skener. |
| Poslužiteljske provjere i arhiva | Python 3.14.7, SQLite 3.50.4, verzija sheme aplikacije 21 | `py -3.14 -c "import sys,sqlite3;print(sys.version,sqlite3.sqlite_version)"` i `PRAGMA user_version` na kopiji baze |

Ove verzije odgovaraju kopiji u kojoj je provjeren kandidat. Verzija SQLite biblioteke i oznaka sheme aplikacije mogu se mijenjati neovisno.

### Uloga pojedinih slojeva

| Sloj | Uporaba u V1 i izvor verzije |
|---|---|
| Web aplikacija | Svelte 5, TypeScript, komponente `.svelte`, reaktivne vrijednosti `$state`, `$derived`, `$effect`, `onMount`, `tick`, spremišta `writable` i `derived`. Postojeća struktura aplikacije ostaje u [main.ts](frontend/src/main.ts) i [dashboard.ts](frontend/src/legacy/dashboard.ts). |
| Izgradnja | Node.js i pnpm, Vite 8, `@sveltejs/vite-plugin-svelte` 7, TypeScript 6, svelte-check 4. Verzijski rasponi su u [package.json](package.json), zaključani paket u [pnpm-lock.yaml](pnpm-lock.yaml), izlaz i podjela modula u [vite.config.ts](vite.config.ts). |
| Sučelje | HTML, CSS Grid, Flexbox, lokalne varijable, spremnički i medijski upiti, `clamp`, sigurna područja zaslona, dijalozi, DOM događaji, `ResizeObserver`, `Intl.DateTimeFormat`, hr-HR i Europe/Zagreb. [v1.css](frontend/src/overview/v1.css), [overview.css](frontend/src/overview/overview.css), [styles.css](frontend/src/styles.css) i stilovi komponenti. |
| Grafika | Ugrađeni SVG za krajolik, simbole, prstene, kratke trendove i grafove u V1. [Mark.svelte](frontend/src/overview/Mark.svelte) sadrži putanje simbola. Postojeće proširene analize koriste i Apache ECharts 6. |
| Klijent i mreža | Fetch, JSON, `AbortController`, provjera datuma i verzije zahtjeva, HTTP stanja, predmemorija i postupno učitavanje. Postojeća PWA koristi [service worker](public/service-worker.js) i datoteke s kontrolnim oznakama u nazivima. Bez mreže raspoloživi su samo ranije pripremljeni sadržaji. Izvorni offline HTML ostaje poseban prototip. |
| Poslužitelj | Python 3.14, FastAPI 0.156.3, Pydantic 2.14.2, Uvicorn 0.54.0, garminconnect 0.3.20 i MCP 1.30.0 prema [requirements.txt](requirements.txt). Pillow 13 je ovisnost drugih dijelova aplikacije. [app.py](app.py), [server.py](server.py), [analitičke rute](studio_analytics/routes.py). |
| Izvori | Garminovi podaci preko postojeće infrastrukture, Runna iCalendar, lokalna SQLite arhiva, dnevnik, odvojena vremenska prognoza i postojeće analize. Privatne adrese kalendara, ključevi i odgovori korisnika nemaju mjesto u repozitoriju. |
| Provjere i posluživanje | Python unittest, FastAPI TestClient, Playwright za Chromium, Firefox i WebKit, SHA-256 za datoteke izdanja, SQLite `integrity_check` i `foreign_key_check`. Produkcija radi kao postojeći Windows zadatak, lokalni poslužitelj i privatni HTTPS preko Tailscalea. |

### Od datuma do kartice

1. [main.ts](frontend/src/main.ts) priprema postojeću aplikaciju i učitava module po potrebi. [dashboardViews.ts](frontend/src/lib/dashboardViews.ts) održava vlasništvo tabova, prečace, položaj, povijest adresa i odredišta sklopivih sekcija.
2. [mount.ts](frontend/src/overview/mount.ts) montira `#day-studio` u `#overview-today`. Postojeći detalji ostaju živi u sklopivim blokovima. [Overview.svelte](frontend/src/overview/Overview.svelte) odabire inačicu i ponovno stvara sadržaj V1 kad se promijeni datum.
3. [API](frontend/src/lib/api.ts) dohvaća `GET /api/dashboard?date=D`. Glavni odgovor donosi `date`, `normalized`, `sources`, postavke i obuhvat. Postoji podrška za nastavak djelomičnog čitanja i prisilno osvježavanje. [day.ts](frontend/src/overview/day.ts) dijeli `Snapshot` s datumom, dnevnim uvidom, kretanjem i kalorijama. Početni prikaz ne dohvaća cijelu povijest za svaki pokazatelj.
4. Odvojeno pristižu `skin` iz `/api/skin-temperature`, `checkIn` iz `/api/journal`, `forecast` iz `/api/weather/forecast` i `archived` iz dnevnog izvještaja. `/api/analytics/overview-week` pokriva traženo razdoblje. Ovisno o odabiru otvaraju se povijest i analiza aktivnosti. Za korisničke događaje postoje `POST /api/journal/events` i `DELETE /api/journal/events/{id}` u punom dnevniku.
5. [trainingV1.ts](frontend/src/overview/trainingV1.ts) sinkronizira kalendar s planom i sažetkom. Vremenske serije ostaju vezane uz jedan lokalni dan. [tabResume.ts](frontend/src/lib/tabResume.ts) upravlja povratkom u postojeću karticu i skicama koje su mu njihovi obrasci prijavili.

### Događaji aplikacije

| Događaj | Uloga |
|---|---|
| `overview:jump` | Prikaži karticu, po potrebi proširi i pomakni na cilj. Dodatni ID aktivnosti ili pokazatelja bira događaj ili seriju. Oznaka `nav` prepušta pomak glavnoj navigaciji. |
| `overview:indicator` | Otvori pokazatelj sa zadanim ili izričito poslanim brojem dana. |
| `overview:bar`, `overview:more`, `overview:fold` | Povezivanje profila i zajedničke donje trake s popisom kartica. |
| `overview:rpe`, `overview:check-rpe-draft`, `overview:rpe-saved` | Ocjena napora za konkretnu aktivnost, zaštita uređivanja i osvježavanje detalja. |
| `overview:check-draft`, `overview:journal-saved` | Otkrivanje postojeće skice i potvrda spremanja dnevnika. |
| `dashboard:navigation`, `dashboard:content-updated` | Odabir taba i poravnanje duboke poveznice nakon pristizanja sadržaja. |

## Održavanje i ponovna provjera

V1.1 uvodi izdvojene baze za svako pokretanje. Pokrenuti u razvojnoj kopiji nakon izgradnje. U glavnom Python okruženju ostaju postojeće produkcijske ovisnosti. Testni dodatak httpx2 sprječava upozorenje o zastarjelom klijentu Starlettea.

```powershell
py -3.14 -m pip install --target tmp/overview-test-http --upgrade httpx2==2.18.1
$env:PYTHONPATH = Join-Path $PWD 'tmp/overview-test-http'
$env:OVERVIEW_SCOPE = 'overview'
foreach ($browser in 'chromium','firefox','webkit') {
  $env:OVERVIEW_BROWSER = $browser
  pnpm exec playwright test -c tests/overview.config.ts --workers=3 overview-v1 overview-training-model
  if ($LASTEXITCODE) { throw 'Provjeri rezultat' }
}
$env:OVERVIEW_BROWSER = 'chromium'
foreach ($group in 'wide','nutrition-calorie-goal','nutrition-meal-settings','nutrition-meal-text','nutrition') {
  $env:OVERVIEW_SCOPE = $group
  pnpm exec playwright test -c tests/overview.config.ts --workers=3
  if ($LASTEXITCODE) { throw 'Provjeri rezultat' }
}
```


Iz korijena odgovarajuće Git kopije, u pripremljenom Windows okruženju s instaliranim ovisnostima, osnovni prolaz može se ponoviti sljedećim naredbama. Baza i sigurnosne kopije moraju biti odvojene od korisničkih podataka.

```powershell
$qa = Join-Path $PWD ('tmp/check-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $qa | Out-Null
$env:GARMIN_DASHBOARD_DB_PATH = Join-Path $qa 'test.sqlite3'
$env:GARMIN_DASHBOARD_BACKUP_DIR = Join-Path $qa 'backups'
pnpm install --frozen-lockfile
pnpm check
pnpm build
py -3.14 -m unittest discover -s tests -p 'test_*.py'
pnpm exec playwright test overview-v1 overview-training-model.spec.ts weather-module.spec.ts --project=chromium
```

[Playwright konfiguracija](playwright.config.ts) koristi lokalni testni poslužitelj na priključku 8878 i vlastitu testnu bazu. Za širi prolaz odvojiti scenarije koji uređuju isti profil i one koji ovise o praznom katalogu u zasebne baze. Tijekom ove isporuke odvojeni su `nutrition-calorie-goal.spec.ts`, `nutrition-meal-settings.spec.ts` i `nutrition-meal-text.spec.ts`. Za Firefox i WebKit dostupna je [izolirana konfiguracija](tests/overview.config.ts). To nisu zadani projekti u glavnoj konfiguraciji.

[Scenariji i zaštite V1](tests/e2e/overview-v1.spec.ts), [vrijeme i povijest](tests/e2e/overview-v1-signals.spec.ts), [trening i kalendar](tests/e2e/overview-v1-training.spec.ts), [zaštita upisa](tests/test_overview_writes.py), [integritet tjedna](tests/test_overview_week.py) i [zone](tests/test_overview_zones.py) čine osnovu regresijskog skupa. [Korisnička revizija](PREGLED_V1_REVIZIJA.md) objašnjava koji su zaključci dobiveni na stvarnom sustavu, a koji iz kontroliranih testova.

Kod svake promjene provjeriti obuhvat po datumu, slučaj nule i izostanka podatka, stanje na sporoj mreži, otvaranje iz drugog taba, učinak na postojeće odluke i povratak kroz staru adresu. Pokretanje izgradnje u produkcijskom direktoriju zaobilazi provjeru izdanja. Postupak aktivacije i povrata vezan je uz [završni zapis izdanja](releases/GPS-20261213-overview-v11-01/ACTIVATION.md).

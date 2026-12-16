# Pregled V1.4 · korisnička revizija

## 16. prosinca 2026. · jedna dnevna kartica

Osam simuliranih korisnika pregledalo je offline izdanje. Sedam ih je dalo ocjenu 8/10 i jedan 9/10. Naknadne dorade obuhvatile su stabilnije otvaranje pojedinog retka, nazive dviju aktivnosti, oznaku aktivnosti bez procjene gubitka znojem, mobilnu kilometražu i prijenos fokusa nakon odabira prečaca.

Na aktivnoj aplikaciji provjereni su sažeti i prošireni prikaz, pojedinačno otvaranje, detalji gubitka znojem i zasebno pamćenje mobilnog i stolnog rasporeda. [Zapis provjere](releases/GPS-20261216-overview-v14-01/verification.json) sadrži rezultate za lokalni i privatni HTTPS pristup. Fizički uređaji i ručna provjera čitačem zaslona ostaju otvoreni.

## 15. prosinca 2026. · Raspored na računalu

[Rezultati aktivacije](releases/GPS-20261215-overview-layout-01/ACTIVATION.md). Na istom dnevnom prikazu pri 1440 px razlika između završetaka stupaca smanjena je s 482 na 56 px prije zajedničkog završnog reda. Na 1000 px Prognoza i Opterećenje počinju u istoj visini. Rezultat se prilagođava visini otvorenih kartica.

Usporedba stare i nove verzije na jednakim oglednim podacima potvrdila je jednak položaj i dimenzije osam kartica na 320, 390, 836 i 999 px. U produkciji su na obje adrese provjerene širine 320, 390, 999, 1000, 1024, 1280, 1440 i 1920 px, otvaranje ACWR-a, sklapanje i povratak sadržaja. U zasebnom profilu provjereni su ručni i automatski raspored, skrivanje, jučer, danas i sutra. Nije bilo preklapanja u tim scenarijima niti pogrešaka skripti. Postavke korisnikova preglednika ostale su sačuvane.

## Prethodna revizija

**14. prosinca 2026.** · [Aktivacija i rezultati](releases/GPS-20261214-overview-v1331-01/ACTIVATION.md) · [Otvorene provjere](PREGLED_V1_TODO.md)

### Podaci i provjere

- Na istom presjeku baze uspoređene su prethodna i nova verzija za 90 dovršenih dana. Sačuvane su sve postojeće veze i sve planirane udaljenosti. Dodatne veze podudaraju se po početku, trajanju i izmjerenoj udaljenosti. Na obje produkcijske adrese ponovljen je pregled svih 90 dana kroz tjedni API, bez dvostrukih veza. Za arhivu je potvrđeno 90/90 dana.
- Detaljni izvor Body Batteryja pri ovoj reviziji ponovno je odgovarao. Na provjerenom dovršenom danu razmak je bio tri minute, bez duplikata ili prekida. Svi provjereni počeci i završeci aktivnosti imali su mjerenje unutar jedne minute. Idućeg jutra provjeren je i nedovršeni dan. Dostupnost cijelog prethodnog razdoblja iz toga se ne može zaključiti. U testovima su provjerene nedostupnost, zastarjelost, korekcije buđenja i prednost svježih uzoraka.
- Provjereni su ručni odabir, poništavanje, jednaki nazivi, proturječni izvještaji, nepoznati ciljevi, skraćeno trčanje, promjena sata te popravak zapisa s pogrešnim vremenom dohvata.

### Produkcijska provjera

Prošlo je 28 koraka lokalno i 27 preko privatnog HTTPS-a. Provjereni su osam kartica, četiri zdravstvena signala, stanje arhive, ritam sažetka, dnevnik, raspored i detalji plana, razlog povezivanja, tri tjedna raspona, vremenska prognoza, graf, sva tri prstena i povijest znojenja, jučerašnje aktivnosti, povratak na danas, prilagodba i isključeni stari alati. Lokalno je dodatno provjeren povratak iz drugih tabova.

Na širinama 320, 390, 836, 999, 1000, 1024 i 1440 px nije nađeno vodoravno prelijevanje. U provjerenim koracima nema pogrešaka JavaScripta, neuspjelih API zahtjeva, nedostupnih datoteka ni upisa preko obrasca. Provjereni su dodir i rotacija emulacijom iPhonea 13 i Pixela 5. Na glavnom prikazu i u četiri dijaloga axe-core nije prijavio kršenja provjerenih pravila WCAG 2.0 i 2.1 A/AA. Ručna provjera na telefonima i uz čitače zaslona ostaje otvorena.

U lokalnom Chromiumu prvi prikaz sažetka trajao je 3,53 s na 1440 px i 1,49 s na 390 px, po jedno mjerenje. Povratak iz Laboratorija u osam pokušaja trajao je 65–84 ms. Medijan 31 otvaranja dijaloga **O sažetku** bio je 79 ms na 1440 px i 55 ms na 390 px. Pri početnom učitavanju nisu zabilježeni ponovljeni zahtjevi na istu API adresu. Mjerenja ovise o opterećenju i stanju predmemorije.

---

## Povijesna revizija V1.3.3

**14. prosinca 2026.** · [Aktivacija i rezultati](releases/GPS-20261214-overview-v133-01/ACTIVATION.md) · [Otvorene provjere](PREGLED_V1_TODO.md)

### Prije aktivacije

- Prozor od 15. rujna do 13. prosinca počeo je s 89/90 provjerenih dana. Učitavanje stvarnog Pregleda završilo je s 90/90, bez zasebnog POST zahtjeva iz kontroliranog preglednika. Svaki od četiriju izvora ima 90 provjerenih dana. Prazna mjerenja ostaju prazna. Kontrolirani testovi obuhvaćaju i nedostupnu vezu, krivi raspon, usporednu dopunu, ograničenja i lokalnu ponoć.
- Uspoređeni su odgovori Garminove veze aplikacije, funkcije za prikaz i zasebna kopija produkcijske baze. Usklađeni su identiteti, trajanja, udaljenosti, kalorije, koraci, cilj, katovi, dnevne zdravstvene vrijednosti i datumi zapisa. Uparivanja Runna plana provjerena su bez automatskog odlučivanja o dvojbenim vezama. Aktivnosti bez procjene znojenja dodatno su provjerene pojedinačno.
- Provjereni su gustoća i razmaci točaka Body Batteryja, buđenja te prozori oko aktivnosti. Pojedinačni dohvat na šest datuma nije povećao gustoću. Dodatni izvor detaljnijih mjerenja vratio je HTTP 404. Osnovni dnevni izvještaj je dostupan. U kontroliranom primjeru provjerene su i guste serije, duplikati, prvenstvo Garminovih ispravaka te izostavljanje istog dana iz usporedbe.
- Na sintetičkim podacima provjereni su ocjena prikaza, ponovno učitavanje, pauza, promjena profila, šifriranje i brisanje. Automatizirana provjera pristupačnosti otkrila je nepodudarnost teksta i naziva na četiri pokazatelja i pet ocjena raspoloženja. Nakon popravka na provjerenim prikazima nema prijavljenih kršenja.

### Produkcijska revizija

Lokalno je prošlo 27 koraka i preko privatnog HTTPS-a 26. Provjereni su prikazi na širinama 320, 390, 836, 999, 1000, 1024 i 1440 px, osam kartica i četiri signala. Nije bilo vodoravnog prelijevanja, pogrešaka JavaScripta, neuspjelih zahtjeva na API aplikacije, nedostupnih datoteka ni upisa preko obrasca.

- Dnevni sažetak, san, Body Battery, HRV i puls u mirovanju. Prikaz broja provjera po izvorima, vremena dohvata i evidencije dnevnog ritma. Skice i otvaranje dnevnika bez promjene zapisa.
- Runna raspored, izvorne upute, uvjeti, tri kalendarska raspona, graf, rad tipkovnicom i usporedba od buđenja. Otvoren je i prethodni dan s treninzima pa je provjeren povratak na danas.
- Sva tri prstena, stanje prije prvog današnjeg treninga, iznos prethodnog dana u odnosu na API, povijest do 90 dana i filtar biciklizma. Mjerenja, izvori, opterećenje, vrijeme, prilagodba, sklapanje i imenik. Povijesni alati ostali su isključeni. Lokalno je provjeren i povratak iz ostalih tabova.
- iPhone 13 u WebKitu i Pixel 5 u Chromiumu provjereni su emulacijom. Prošli su dodir, rotacija, pristupačni nazivi, promjena osnove usporedbe, fokus i zatvaranje dnevnika te postavke. U dodatnom testu axe-core 4.14.1 provjereni su glavni Pregled, O sažetku, dnevnik, prilagodba i Body Battery prema primjenjivim automatiziranim pravilima WCAG 2.0 i 2.1 A/AA. Provjera čitačima zaslona i fizičkim uređajima ostaje otvorena.

### Brzina u lokalnom Chromiumu

| Širina | Prikaz uz raspoloživu predmemoriju poslužitelja | Povratak iz Laboratorija, 4 mjerenja | Medijan otvaranja O sažetku, 31 mjerenje |
|---|---:|---:|---:|
| 1440 px | 567 ms | 48–51 ms | 74 ms |
| 390 px | 896 ms | 49–51 ms | 42 ms |

U zasebnoj prvoj reviziji nakon aktivacije do prikaza je trebalo 3494 ms lokalno i 889 ms preko privatnog HTTPS-a. To su pojedinačna opažanja pri različitim stanjima predmemorije. Prvo učitavanje uz vanjske izvore može trajati dulje od sekunde. U ponovljenim mjerenjima nisu se ponavljali jednaki API zahtjevi. Broj DOM čvorova ostao je jednak nakon 31 otvaranja. Između 10. i 30. otvaranja memorija JavaScripta nakon čišćenja ostala je stabilna u oba profila.

### Baza i nastavak provjera

Neposredno nakon aktivacije svih 52 tablice bilo je nepromijenjeno. Nakon revizije u sedam tablica promijenjena su samo vremena dohvata ili posljednjeg viđenja. Nema razlike u broju redaka, izmjerenim vrijednostima i dnevniku. Integritet je uredan.

Sedmodnevna evidencija na uređaju od 14. do 20. prosinca i stvarne ocjene vremena prikaza ostaju otvorene do završetka razdoblja. Rezultati iz testnih preglednika ne mjere korisnikove osobne preferencije.

---

## Povijesna revizija V1.3.2

**13. prosinca 2026.** · [Aktivacija i rezultati](releases/GPS-20261213-overview-v132-01/ACTIVATION.md) · [Otvorene provjere](PREGLED_V1_TODO.md)

### Prije aktivacije

- Provedena je rekonstrukcija sedam dovršenih dana prema zabilježenim počecima, trajanjima i dostupnim vremenima buđenja. Satnice nisu dodavane cjelodnevnim planovima. Vremenski pragovi dodatno su provjereni kontroliranim primjerima. Rezultati su korišteni za odabir prilagodljivih postavki.
- Potvrđeno je da se pregledana revizija Runna plana nakon ponovnog učitavanja više ne nudi kao nova, a sljedeća revizija ponovno pokreće obavijest. Ispravljena Garminova procjena ostaje vidljiva do potvrde.
- Provjereni su pohrana i povratak šifrirane skice, promjena profila, uklanjanje, istek, rotacija i otvaranje lokalne skice kada dohvat dnevnika ne odgovara. U kontroliranom testu izgubljen odgovor nakon prihvaćenog upisa nije doveo do ponovnog slanja. Za sukob uređivanja korištena su dva odvojena profila preglednika i stvarni API s izoliranom testnom bazom.
- Provjereni su povratak iz Analize trčanja, dodir i rad tipkovnicom. Chromium je dodatno provjerio zamrznutu stranicu sa servisnim radnikom preko ponoći, prekid veze i spremanje samo na izvorni datum.
- Testovi dopune obuhvaćaju potvrđene dane bez mjerenja, datume koje razdvaja već potvrđeni dan, privremene pogreške, ograničenje učestalosti, najviše jedan niz od 14 dana po prolazu i ponovno otvaranje bez ponovnog zahtjeva za već provjerene dane.

### Sedam dana od 6. do 12. prosinca

U svakom danu zabilježene su tri aktivnosti. Provjeren je prikaz nakon prve aktivnosti i prije sljedeće te večernji prikaz svih sedam dana. Jutarnji prikaz odgovarao je svim dostupnim vremenima buđenja (6/6). Za preostali dan nije izmišljeno vrijeme buđenja. Sedam planova bez satnice ne može potvrditi stvarni prag za odbrojavanje. Kad vrijeme sljedećeg treninga nije poznato, sažetak prikazuje završeni trening bez tvrdnje da je korisnik između dvaju treninga. Ovo je ponavljanje podataka kroz pravila, a praćenje uživo ostaje otvoreno.

### Nakon aktivacije

Provedena su 23 koraka lokalno i 22 preko privatnog HTTPS-a na širinama 320, 390, 836, 999, 1000, 1024 i 1440 px. Nije bilo vodoravnog prelijevanja, pogrešaka JavaScripta, neuspjelih API poziva, nedostupnih datoteka ni upisa preko obrasca.

- Pregledano je osam kartica, uključujući sažetak, povijest sna, Body Battery, HRV i puls u mirovanju. Otvoreni su stanje arhive, kontrole skice i postojeći dnevnik bez izmjena.
- Provjereni su raspored i detalji plana, tri tjedna kalendara, načini prikaza tijeka dana i upravljanje grafom tipkovnicom. Dnevni Sweat Loss uspoređen je sa zbrojem iz API-ja. Provjereni su i ostali prsteni, povijest, filtar biciklizma, mjerenja, izvori, opterećenje i vrijeme.
- Provjereni su prilagodba rasporeda i četiriju vremenskih postavki, sklapanje kartica, imenik, odsutnost starih alata te odlazak na druge tabove i povratak.
- U dodatnoj emulaciji iPhonea 13 (WebKit) i Pixela 5 (Chromium) provjereni su dodir u oba položaja, fokus i zatvaranje dnevnika, arhiva, prikaz nakon buđenja, postavke i pristupačni nazivi. Nije bilo pogrešaka ni upisa. Fizički uređaji i čitači zaslona nisu bili dostupni.

### Provjera podataka u produkciji

Zasebna automatska dopuna za 14. rujna – 12. prosinca vratila je arhivu s 88/90 na 90/90 provjerenih dana. Za 24. i 25. rujna postojala su mjerenja uz neuspjele statuse dohvata. Četiri ciljana dohvata potvrdila su osam zapisa, po dva za svaki izvor. Dnevni sažeci, stres, san i HRV sad imaju ukupno 360/360 potvrđenih provjera. Tri noći bez vrijednosti sna i HRV-a ostale su bez vrijednosti.

Usporedba sa sigurnosnom kopijom obuhvatila je 52 tablice. U 45 nema promjena. U preostalima su osvježene vremenske oznake i podaci o uspješnosti dohvaćanja. Broj redaka po tablici ostao je jednak, bez promjene izmjerenih vrijednosti i bez izmjena korisničkog dnevnika.

---

## Povijesna revizija V1.3.1

**13. prosinca 2026.** · [Aktivacija i rezultati](releases/GPS-20261213-overview-v131-01/ACTIVATION.md) · [Otvorene dorade](PREGLED_V1_TODO.md)

Privatna usporedba obuhvatila je prethodnih 90 dovršenih lokalnih dana i dodatnu povijest za izračun osobnih raspona. Korišteni su izvorni odgovori dostupni preko Garminove veze aplikacije, arhiva i izračuni Pregleda. Provjereni su datumi i identiteti, procjene po danu, točke energije i buđenja, izvršeni intervali te pokrivenost dnevnih mjerenja. Nakon ciljane dopune nedostajućeg razdoblja u arhivi provjerene su sve dostupne vrijednosti. Osobni izvještaj i CSV ostaju izvan Gita.

Na stvarnim podacima provedena je 21 provjera lokalno i 20 preko privatne HTTPS adrese u Chromiumu.

| Područje | Provjereno ponašanje |
|---|---|
| Sažetak i pokazatelji | Osam kartica, četiri glavna pokazatelja, objašnjenje sažetka, san, energija, HRV s osobnim rasponom i puls u mirovanju. Lokalno su otvoreni prikazi 7, 28 i 90 dana. |
| Dnevnik i raspored | Dnevnik otvoren i zatvoren bez upisa. Provjereni su Runna raspored, izvorne upute i izbor dana u tri tjedna. |
| Intervali | Odvojena provjera produkcijskog API-ja na stvarnom trčanju potvrdila je podudarnost redoslijeda, trajanja i udaljenosti svake radne dionice sa satom. Gumb i usporedba s ciljevima provjereni su s kontroliranim podacima u tri preglednika. |
| Tijek dana | Odabir uzorka tipkovnicom, prikaz izoliranih točaka i promjena načina usporedbe u oba smjera rade na obje adrese. |
| Aktivnost i ciljevi | Otvorena su sva tri prstena. Iznos u sredini i oznaka podudaraju se sa zbrojem dostupnih procjena. Provjereni su izbor aktivnosti, 90 dana, filtar bicikla, pokrivenost i povratak na sve aktivnosti. |
| Ostale kontrole | Otvaranje mjerenja i opterećenja, izvori, prognoza, postavke, sažimanje, popis kartica i lokalni povratak iz ostalih tabova. Stari alati i dodatni moduli ostaju isključeni. |

Na širinama 320, 390, 836, 999, 1000, 1024 i 1440 px nema otkrivenog vodoravnog prelijevanja provjerenih kartica i navigacije. Nema pogrešaka skripti, API-ja i statičkih datoteka ni probnih korisničkih upisa tijekom revizije. Testovi ranije otvorenih kartica koristili su stvarne datoteke i simulirani API.

Granice provjere uključuju emulaciju mobilnih uređaja, kontrolirane upise dnevnika i kontrolirane primjere za slučajeve bez stvarnih zapisa. Fizički uređaji i čitači zaslona ostaju u V1.3.2.

---

## Povijesna revizija V1.3

**13. prosinca 2026.** · [Aktivacija](releases/GPS-20261213-overview-v13-01/ACTIVATION.md) · [Prijedlog dorada](PREGLED_V1_TODO.md)

Na lokalnoj i privatnoj adresi provjeren je isti Pregled s osam kartica i četiri glavna pokazatelja. Prošlo je 20 koraka lokalno i 19 preko privatne adrese. Povratak iz drugih tabova dodatno je provjeren lokalno.

| Radnja | Rezultat |
| --- | --- |
| Otvaranje sažetka, sna, Body Batteryja, HRV-a i pulsa | Otvaraju se objašnjenje i pojedinačni detalji. Na obje adrese ima povijesnih uzoraka i graf prikazuje osobnu referencu Body Batteryja. |
| Provjera Runna rasporeda i tjedna | Otvoreni su raspored, detalji plana i dan u svakom od tri tjedna. |
| Provjera aktivnosti | Vrijednost prstena i tekst odgovaraju zbroju dostupnih procjena u dnevnom odgovoru. Povijest je dostupna i otvoren je filtar od 90 dana. Usporedba s izvornim zapisima Garmin Connecta za sve dane ostaje otvorena. |
| Čitanje dnevnika | Prozor se otvara i zatvara. Ponašanje skice i sukoba verzija testirano je s kontroliranim podacima, bez promjene stvarnih bilješki. |
| Tijek dana, mjerenja, energija, vrijeme, postavke | Provjereni su graf, izbori, proširivanje i sažimanje kartica te izbornik prikaza. Stari alati i njihovi dodatni moduli ostali su isključeni. |
| Prikaz na manjim zaslonima | Na 320, 390, 836, 999, 1000, 1024 i 1440 px nema otkrivenog vodoravnog prelijevanja provjerenih kartica i navigacije. Korištena je emulacija. |

Nije bilo pogrešaka skripti, API-ja i statičkih datoteka ni probnih korisničkih upisa. Ranije otvorene kartice provjerene su uz simulirani API i stvarne datoteke oba izdanja. Obje su nakon promjene učitale odgođeni modul, a nakon osvježavanja novi Pregled.

Četrdeset scenarija ostaje u offline prikazu. Ova provjera obuhvaća dostupno stanje u produkciji. Fizički uređaji, čitači zaslona, stvarni istodobni unos s dva uređaja i višednevna provjera još su otvoreni.

---

## Povijesna korisnička revizija V1.1

**13. prosinca 2026.** · [Tehnička dokumentacija](PREGLED_V1.md) · [Dovršeni i otvoreni zadaci](PREGLED_V1_TODO.md) · [Dokaz produkcijske provjere](releases/GPS-20261213-overview-v11-03/verification.json)

## Aktivni Pregled bez starih alata

[Izdanje GPS-20261213-overview-v11-03](releases/GPS-20261213-overview-v11-03/ACTIVATION.md) prošlo je 54 ciljane provjere u Chromiumu i 27 u WebKitu. Produkcijska provjera uključila je 20 koraka lokalno i 19 preko privatne adrese, bez probnih upisa. Provjereni su prsten, čitanje dnevnika, prognoza, kalendar, prečaci i odsutnost starih modula. Mobilni prikaz je emuliran. Ranije revizije i prijedlozi niže opisuju stanje prije isključenja.

## Produkcijska provjera dorada V1.1

[Aktivacija GPS-20261213-overview-v11-02](releases/GPS-20261213-overview-v11-02/ACTIVATION.md) zadržava najnovije promjene prehrane i analize intervala. Nakon usklađivanja prošlo je 549 Python testova i 84 provjere Pregleda u Chromiumu. Na obje adrese potvrđeni su zbroj procjena, prikaz u ml, dodir središta i otvaranje detalja bez probnih korisničkih upisa. V1.2 ostaje zaseban prototip.

## Ponovna lokalna provjera nakon dviju dorada prstena

Ovaj prolaz odnosi se na radnu granu nakon izdanja `GPS-20261213-overview-v11-01`. Zapisi o ranijoj produkcijskoj aktivaciji niže ostaju povijesni.

| Radnja | Opažanje |
|---|---|
| Pročitati iznos na uskom zaslonu | Na 390 px iznos i jedinica u središtu imaju dovoljno mjesta, a na 320 px popis se premješta ispod prstena. Dodir prikazanog iznosa otvara njegov detalj. |
| Razlikovati staru kopiju od nepotpunog zbroja | Ogledna 1.216 ml uz 2/2 i starije vrijeme dohvata prikazana su bez znaka ≥. Kod 2/3 isti je poznati iznos označen s ≥. Starost i nedostatak podataka mogu se pojaviti zajedno. |
| Izmijeniti ili ukloniti zapis pa osvježiti | U kontroliranom odgovoru zbroj od 1.216 ml pao je na 832 ml nakon promjene jedne procjene. Uklanjanjem svih zapisa prikaz se vratio na „Bez aktivnosti”. |
| Otvoriti dnevnik pa izgubiti mrežu preko ponoći | Chromium je potvrdio zamrzavanje stranice prije ponoći i nastavak poslije nje. Bio je aktivan service worker. Prvi pokušaj spremanja pokazao je grešku i sačuvao tekst. Nakon povratka veze ručno spremanje upisalo je bilješku samo na izvorni datum u izdvojenoj bazi. Birač je prešao na novi dan. |
| Brzo promijeniti šest datuma | U oba redoslijeda zakašnjelih odgovora ostali su usklađeni datum zaglavlja, odabrana pločica kalendara, količina i popis u dijalogu. |
| Koristiti dodir i tipkovnicu | Provjereni su dodir grafa, promjena dimenzija prozora, pisanje i odustajanje bez upisa te povratak iz analize na odabrano trčanje. Provjereni su naziv prstena, obuhvat, stanje dijaloga i povrat fokusa. Za poveznicu u WebKitu korišten je izravan fokus. Chromium i Firefox prošli su Tab i Shift+Tab. |

Izgradnja je prošla uz postojeće upozorenje o veličini izlaznih paketa. Svelte je prijavio 0 pogrešaka i 0 upozorenja. Prošlo je svih **539 Python testova**, među njima 65 za Pregled.

U Playwrightu je prošlo **180 provjera**. U ciljanom skupu Chromium je prošao 49, WebKit i Firefox po 48, uključujući svih 15 scenarija u svakom pogonu. U Chromiumu je dodatno prošlo 35 provjera starijih prikaza, izvora, osvježavanja i poveznica. Zamrzavanje preko protokola Chromium DevTools dostupno je samo u Chromiumu pa je taj slučaj preskočen u druga dva pogona. [Provjera datuma](tests/e2e/overview-v11-resume.spec.ts) zahtijeva [izoliranu konfiguraciju](tests/overview.config.ts). Vrijeme je simulirano. Fizički uređaji, instalirana PWA, prekid procesa i stvarni govor čitača zaslona ostaju na [popisu](PREGLED_V1_TODO.md).

## Prijedlog prioriteta za V1.2 · još nije implementirano

1. **Što još imam danas?** U postojećem sažetku istaknuti prvi preostali trening ili potrebnu provjeru veze. Za dvije sesije prikazati dovršenu i preostalu s vremenom kad je potvrđeno. Kad je sve gotovo, ponuditi sutrašnji plan.
2. **Što se promijenilo nakon osvježavanja?** Objasniti promjenu iznosa ili plana jednim kratkim retkom samo kad postoje usporedivi zapisi istog datuma. Bez pouzdanog identifikatora prikazati promjenu zbroja bez nagađanja o uzroku.
3. **Gubitak znojem po aktivnosti.** U postojećem dijalogu prikazati međuzbrojeve treninga i saune. Kad postoje pouzdano trajanje i procjena, prikazati ml/h za pojedinu aktivnost. Za usporedbu sa sličnim treninzima istaknuti sport, broj uzoraka i obuhvat.
4. **Tijek dana bez traženja točke na grafu.** Uz postojeći graf ponuditi tekstualni popis odabranih mjerenja oko treninga. Zadržati vrijeme, jedinicu i vidljive praznine. Omogućiti prolazak čitačem zaslona i tipkovnicom.
5. **Skica dnevnika nakon zatvaranja aplikacije.** Ponuditi izričit izbor lokalnog čuvanja, datum, rok i brisanje. Pri povratku provjeriti postoji li noviji zapis. Spremanje ostaviti korisniku.

Prehrana ostaje zaseban tab. Procjena znojenja ne postaje cilj unosa tekućine.

## Korisnički zadaci nakon aktivacije

| Što želim kao korisnik | Procjena nakon nadogradnje | Korist i ograničenje |
|---|---|---|
| Razumjeti današnje stanje | Naslov s izvedbom i status plana čine jednu poruku. Potvrđena izvedba ima prednost nad najavom. | Visoka. Dok izvor još stiže, prikaz može prijeći iz stanja učitavanja u potpun odgovor. |
| Razlikovati dob mjerenja i dohvata | Vrijeme izvora je zasebno. Body Battery, puls i stres pokazuju svoje zadnje očitanje. | Visoka. Nov dohvat može sadržavati stariji uzorak. |
| Otvoriti dnevnik ili ocijeniti težinu treninga | Oba dijaloga imaju svoju ulogu. Ocjena aktivnosti odnosi se samo na točno određenu aktivnost. | Visoka. U reviziji se izlazi bez spremanja. |
| Provjeriti koji trening treba odraditi | Izvorne upute i raspored ostaju povezani s odabranim datumom. | Visoka. Kada nema pouzdanog vremena početka, ne prikazivati izmišljeni sat. |
| Pogledati jučer ili sutra | Odabir dana, tri prozora kalendara, sažetak pojedinog dana, povratak na danas. | Visoka. Sutra je dostupna prognoza uz plan bez današnjih mjerenja. |
| Provjeriti kontinuitet mjerenja | Četiri početna pokazatelja, vremenska crta, satnice i duži rasponi. | Visoka. Praznine su vidljive. Duža povijest ovisi o lokalnoj arhivi. |
| Otvoriti baš odabrano trčanje | Analiza bira isti ID i vraća korisnika na događaj. | Visoka. Sačuvana je zasebna nadogradnja Analize trčanja. |
| Saznati procjenu gubitka znojem | Plavi prsten, iznos u ml, obuhvat, stavke treninga i zasebno označena sauna. | Visoka nakon aktivnosti. Za usporedbu različitih dana koristiti ml jer se skala prilagođava iznosu. |
| Provjeriti korake i minute intenziteta | Dva cilja imaju detalje. Količina znojenja ne računa se kao sportski cilj. | Visoka. U kompaktnom prikazu izostaju ponovljene horizontalne trake. |
| Razumjeti aktivne kalorije | Objašnjenje razdvaja dnevni zbroj od pojedinačne aktivnosti. | Srednja. Nema potrebe ponavljati prehrambeni saldo u Pregledu. |
| Provjeriti san, oporavak, kretanje i zone | Četiri podkartice i zone za dan ili sedam dana. | Visoka za provjeru pojedinosti. Zone se odnose na trčanje. |
| Provjeriti prognozu i uvjete treninga | Dnevna prognoza i vremenski prozor treninga imaju odvojene namjene. | Visoka prije treninga. Poslije treninga prednost ima izvedba. |
| Razumjeti ACWR | Otvaranje objašnjenja uz akutno i kronično opterećenje. | Srednja. Detaljna procjena ostaje u Treningu & Load. |
| Prilagoditi ekran | Profili, sklapanje i skrivanje, izbor pokazatelja i prečaci. | Visoka. Odvojene adrese zadržavaju zasebne postavke. |

Ovo je praktična procjena tokova i dostupnih radnji. Nema intervjua sa sportašima ni zaključaka o učestalosti upotrebe.

## Povijesna usporedba alata prije isključenja

| Prikaz | Što se ponavlja | Odluka |
|---|---|---|
| Garminovi dnevni signali | Dio brojki sažetka i Mjerenja dana | Zadržati duboke adrese i osobne usporedbe. Sažetak je glavni ulaz. |
| Ciljevi i potrošnja energije | Koraci i aktivna potrošnja | Brojevi u Pregledu dovoljni su za prvi pogled. Detalji razdoblja i izvora ostaju u sklopivom bloku. |
| Izvještaj, raspored i prognoza | Plan i dnevna satnica | Zadržati izvještaj s obrazloženjem, izvorne upute i detaljnu prognozu. |
| Puni dnevnik | Raspoloženje, umor i bilješka | Zadržati zbog dnevnog RPE-a, bolnosti, povijesti i događaja koji nisu svi u brzom obrascu. |
| Koncepti A/B/C i klasični raspored | Isti datum i izvori | Nema nove analitičke koristi u svakodnevnom radu. Sačuvani su za usporedbu i ranije adrese. |
| Ilustracija, ponovljeni filtri i trake | Vizualni kontekst, ponovljene radnje | Ilustracija je dekorativna. Smanjena je u kompaktnom prikazu. Uklonjene su prazne kategorije i ponovljene trake u kompaktnom profilu. |

## Mjerenje otvaranja

Na prvom kandidatu V1.1 s istim oglednim podacima provedeno je deset parova otvaranja na svakoj širini, ukupno 40. Chromium, lokalni poslužitelj, kontrolirani API, service worker isključen. Brojevi u ćeliji su medijan i 90. percentil. Prvo otvaranje koristi novi kontekst, ponovljeno isti kontekst. Mrežno presretanje u Playwrightu utječe na HTTP predmemoriju. Ovo nije mjerenje brzine Garminovih servisa ili usporedba s V1.

| Širina i ulaz | Sažetak (ms) | Kalendar (ms) | Otvaranje detalja prstena (ms) | Zahtjevi | Prijenos (B) |
|---|---:|---:|---:|---:|---:|
| 390 · prvi | 960 / 1 173 | 996 / 1 200 | 107 / 123 | 33 / 33 | 294 967 / 296 439 |
| 390 · ponovljeni | 483 / 679 | 520 / 706 | 85 / 98 | 33 / 33 | 294 967 / 296 441 |
| 1440 · prvi | 1 024 / 1 339 | 1 066 / 1 370 | 134 / 151 | 33 / 33 | 294 967 / 296 441 |
| 1440 · ponovljeni | 485 / 598 | 517 / 632 | 102 / 115 | 33 / 33 | 294 967 / 294 967 |

Prijenos je zbroj preglednikovih `transferSize` iz navigacije i resursa do otvaranja detalja. Broj zahtjeva uključuje lokalno simulirane odgovore. Iznosi ne predstavljaju ukupni promet cjelodnevnog korištenja. ECharts je najveći zasebni paket oko 617 kB prije sažimanja prijenosa. V1.1 za prsten koristi postojeći SVG bez uvoza dodatne biblioteke.

## Provjere i nalazi V1.1

- [Aktivacija i povrat](releases/GPS-20261213-overview-v11-01/ACTIVATION.md) evidentiraju produkcijski kod `bb3f425`. Uspješna je provjera obaju izvora i svih 52 tablica bez promjene podataka pri aktivaciji.
- Neovisnim čitanjem Garminova popisa za današnji dan dobiven je isti datum, broj aktivnosti, broj procjena i zaokruženi zbroj kao u novom dnevnom API-ju. Usporedio sam ga i s prikazom na zaslonu. Osobni iznosi i snimke ostaju izvan Gita.
- U završnom Chromium prolazu lokalno je prošlo 25 koraka, a preko privatne adrese 24. Sažetak i kalendar u prvoj su provjeri postali vidljivi nakon 3,68 i 3,73 s, u sljedećoj nakon 0,91 i 0,92 s. Riječ je o dva različita učitavanja. Nema temelja za uspoređivanje brzine tih veza.
- Provjereni su otvaranje sva tri prstena i pojedinosti znojenja, četiri pokazatelja, tri raspona kalendara, analiza i povratak na isti trening, sutrašnji plan i prognoza, dnevnik i RPE bez spremanja, Tijek dana, ciljevi i potrošnja, zone, objašnjenje ACWR-a, uređivanje rasporeda bez spremanja, sklapanje i povratak iz drugih tabova. Na širinama 320, 390, 836, 999, 1000, 1024 i 1440 px nema otkrivenog vodoravnog prelijevanja provjerenih kartica i traka. Nije bilo pogrešaka resursa, API-ja i JavaScripta. Zahtjevi za promjene korisničkih zapisa su blokirani. Nije bilo pokušaja takvog upisa.
- Usporedba mobilnih prikaza 390 px prije i poslije pokazuje da je početak sažetka pomaknut približno 72 px naviše. Na zaslonu 390 × 844 sada se vidi i početak kartice Runna. Plavi prsten na uskom zaslonu ima vrlo malen središnji natpis. Pripadajući red s većim iznosom u ml ostaje glavni način čitanja.
- Prvo lokalno učitavanje privremeno je prikazalo zadnji poznati zbroj s oznakom starijeg izvora. Sljedeći prolaz imao je svjež izvor i istu vrijednost. Poznat broj procjena u spremljenom popisu nije jamstvo da su stigle sve nove aktivnosti. Preporuka je u idućoj doradi zasebno označiti starost i manjak pojedinačnih procjena, tako da oznaka „≥” ostane samo uz nepotpun zbroj.
- Prvi široki Chromium prolaz imao je 501 uspješan od 504 testa. Test profila prehrane i dva vremenski ograničena testa Treninga prošli su na zasebnim ponavljanjima. Tri izdvojene skupine Prehrane prošle su dodatnih osam slučajeva. Jedno pokretanje probnog poslužitelja isteklo je prije testiranja i ponovljeno je. Firefox i WebKit prošli su svaki po 43 ciljane provjere, uključujući svih 15 scenarija. Nakon integracije najnovije Analize trčanja ponovljeni su izgradnja, provjera Sveltea, svih 536 Python testova i 68 ciljanih Chromium provjera. Široki skup i druga dva pogona odrađeni su na kandidatu prije integracije te zasebne nadogradnje.
- Četiri dodatna prolaza sa simuliranim satom i presretnutim upisom potvrdila su zadržavanje datuma dnevnika preko prijestupnog dana, proljetne i jesenske promjene sata u Zagrebu te prijelaza godine. Stvarna višesatna suspenzija aplikacije i rad čitača zaslona ostaju otvoreni.
- U [kontrolnom popisu](PREGLED_V1_TODO.md) razdvojeni su provedeni zahvati i provjere koje traže uređaj ili dodatnu simulaciju.

---

# Povijesna revizija V1

Sljedeći dio čuva izvorne nalaze izdanja V1-02 i svih 15 primjera za usporedbu. Spominjanje vode, praznih filtara i ostalih ranijih ponašanja u tom dijelu odnosi se na V1 prije izmjena opisanih iznad.

## Pregled V1 · korisnička revizija i verifikacija

**13. prosinca 2026.** · aktivno izdanje `GPS-20261213-overview-v1-02` · [sastav i tehnologije](PREGLED_V1.md) · [popis rada](PREGLED_V1_TODO.md) · [provjera produkcije](releases/GPS-20261213-overview-v1-02/verification.json)

**Zaključak za korisnika.** Na jednom mjestu mogu vidjeti što je planirano, koliko je odrađeno i kojim je mjerenjima pokriven taj dan. Najviše vremena štedi prijelaz iz plana ili vremenske crte u analizu točnog trčanja i natrag. Najveći preostali rizik za razumijevanje je razlika između vremena dohvata i vremena mjerenja. Posebno je vidljiva kad je trening već zapisan, a dnevni pokazatelji još nisu osvježeni.

**Što bih dalje mijenjao.** Prvo bih precizirao poruku nakon završenog treninga i označio koji se podaci još učitavaju. Na malom zaslonu potom bih smanjio dvostruko zaglavlje i uklonio suvišne prikaze praznih filtara. Zadržao bih vidljiv ulaz u dnevnik, pristup svim detaljima i postojeći tab Prehrana.

## Što je pokazao rad sa stvarnim zapisima

Prva aktivacija `c431ac7` omogućila je pregled na stvarnom sustavu. Naknadne ispravke u `1e71efe` provjerio sam najprije na izdvojenim podacima, zatim u produkciji. Rezultati se odnose na trenutak provjere. Novi uvoz legitimno mijenja pokrivenost i raspored.

| Problem pri prvom prolazu | Posljedica | Ispravak i potvrda |
|---|---|---|
| Kalendar 7.–13. prosinca prikazao je 13 planova jer je izvještaj s izvedbom mogao biti zaseban događaj. | Višak planova, nepotrebna provjera veze i nepouzdan zbroj. | Odvojeni su izvorni plan, izvještaj i eventualne upute. Nakon aktivacije tjedni 30. studenoga – 6. prosinca i 7.–13. prosinca imaju svaki po sedam planova s jednoznačnim automatskim podudaranjima. Za 14.–20. prosinca zabilježeno je pet planova. Aktivnosti budućih dana ne popunjavaju se nulama. |
| Kod nedjeljnog cjelodnevnog plana nedostajao je izravno spremljen ukupni cilj. | Preuzimanje izmjerenih kilometara pogrešno bi izjednačilo cilj i izvedbu. | U ovom primjeru cilj potvrđuju dvije podudarne oznake iz naslova izvornog plana. Bez pouzdanog cilja prikazuje se nepoznata vrijednost. Testovi čuvaju izričito otkazivanje, stare odluke i odvojene stvarne treninge jednakog naziva. |
| Poziv na provjeru veze uklanjao je prečac dnevnika. | Korisnik bi morao tražiti puni dnevnik ili odlučiti o treningu prije bilješke. | Dostupne su obje radnje. Scenarij 15 provjerava njihovu istodobnu dostupnost. U produkciji su provjereni otvaranje i izlazak bez spremanja. |
| Graf se otvarao na jednoj satnici i kad zadnji uzorci nisu istodobni. | Crtice su izgledale kao nedostatak cijele serije. | Pri otvaranju i vraćanju na zadnja mjerenja svaka serija ima svoju vrijednost i vrijeme. Oba aktivna prikaza prošla su odabir triju serija, odlazak na kraj i povratak. Ručno odabrani zajednički trenutak i dalje poštuje stvarne praznine. |

Nakon toga uočene su i manje nejasnoće. Dok stižu dnevni izvori, sažetak može navesti nepotpunost, a kalendar već imati povezanu izvedbu. Nakon završetka učitavanja na obje su adrese potvrđeni otrčana udaljenost u naslovu i završeni trening na kartici. Rečenica „U planu je…” i tada se može pročitati kao najava. Izmjena teksta i prikaza svježine prva je preporuka za sljedeću verziju.

## Svih 11 nalaza iz pripreme implementacije

Ovo je provjera odluka iz ranije stavke **3. Važni nalazi za buduću implementaciju**. Brojevi ispod označavaju konkretne nedostatke prototipa. Stupac s granicom opisuje očekivano ponašanje kad izvor nije dovoljan.

| Br. | Nalaz | Rješenje u V1 i kako ga provjeriti | Granica |
|---|---|---|---|
| 1 | Prototip je imao umjetne nizove pulsa i stresa. | Normaliziraju se stvarni vremenski označeni uzorci Garmina. Tijek dana prikazuje praznine i pojedinačne točke. Dostupnost sva tri toka potvrđena je na aktivnom prikazu. | Prosječni dnevni stres i puls u mirovanju nisu zamjena za vremenske nizove. |
| 2 | Ručna potvrda veze nestajala je nakon ponovnog učitavanja. | Lokalna SQLite povijest čuva plan, reviziju, ID aktivnosti, odluku i verziju. Provjereni su potvrda, ponovno čitanje, pokušaj sa starom verzijom i poništavanje. | Korisničke odluke u produkciji nisu mijenjane testovima. Nove ili nejasne veze traže provjeru. |
| 3 | Kratki dnevnik mogao je prebrisati druge odgovore ili skratiti bilješku. | Djelomični upis čuva izostavljena polja. Test obuhvaća 450 znakova, umor 0, bolnost, dnevni RPE, istodobnu izmjenu i 409. Napor aktivnosti ima zasebnu provjeru ID-ja, datuma i prethodnog sadržaja. | Zaštita od istodobnog upisa ovisi o očekivanoj verziji koju šalje klijent. Odustajanje odbacuje otvorenu skicu. |
| 4 | Jedan zbroj od sedam dana nije pokrivao sva tri razdoblja. | Tjedan sadrži ponedjeljak do nedjelje, prethodnih sedam završava odabranim datumom, idućih sedam kreće sutradan. Uspoređeni su prozori koji se preklapaju i datumi preko granica mjeseca i godine. | Broj `plan7d` pripada zasebnom rasporedu. |
| 5 | Više aktivnosti i ponovljeni identifikatori mogli su dati pogrešnu izvedbu. | Tekstualni ID, sport, datum i pokrivenost određuju ulazak u zbroj. Trčanje, bicikl i šetnja provjereni su odvojeno. U naknadnoj provjeri uklonjen je i dvostruki prikaz Runna izvještaja kao plana. | Jedan plan s dvjema stvarnim snimkama ne spaja se sam. Dvije legitimne zasebne stavke istog naslova ostaju zasebne. |
| 6 | Body Battery imao je proizvoljan referentni pojas. | Uklonjen je nepodržani pojas u skladu s odlukom O6. Dostupni su stvarna krivulja, zadnje mjerenje, vrijeme, maksimum kad ima uzoraka i povijest. | Usporedba za isti sat prethodnih dana ostaje buduća mogućnost ako se osigura odgovarajuća baza. |
| 7 | Povijest od 90 dana prelazila je raspon dnevnog odgovora. | Koristi se analitička arhiva s izričitim početkom i završetkom. Ručna dopuna i pravilo svježine štite osvježeni stariji dan od zastarjelog dnevnog niza. | Prozor od 90 dana može sadržavati manje od 90 mjerenja. |
| 8 | Zadnji budući dan i satni podaci često nisu bili dostupni. | Dohvat traži osam datuma uključujući danas. Provjereni su T+7, polovične satnice, nedostupan završetak, ograničenja polja i ponovni pokušaj poslije 503 i kvara modula. | Uvjeti ovise o vremenskom izvoru. Plan ostaje vidljiv i bez prognoze. |
| 9 | Nije bilo jasno odnose li se zone na sva kretanja. | Naziv „Zone pulsa pri trčanju”, dva raspona, vrijeme u minutama i sekundama, ukupno, udjeli i oznake obuhvata. Test razlikuje izmjerenu nulu, nepoznatu zonu i razdoblje bez trčanja. | Trajanje svih aktivnosti u kalendaru ima drugačiji obuhvat. |
| 10 | Prilagodba je bila ograničena na offline primjer. | Dva profila, poredak, skrivanje, sklapanje, odabir pokazatelja, gustoća, početni raspon, prečaci i smanjene animacije. Provjereni su reset, neispravna pohrana i privremeno otvaranje. | Postavke ostaju na istom uređaju i adresi. |
| 11 | Novi prikaz se otvarao samo izborom koncepta. | Korijenska adresa otvara V1. Očuvani su A, B, C, klasični raspored, izravne poveznice i put povrata. Provjeren je prijelaz iz već otvorenih kartica. | Puni povrat aplikacije obuhvaća i datoteke poslužitelja. Adresa za klasični prikaz mijenja samo sučelje. |

## Kako sam ga koristio

Pregled je provjeren iz perspektive korisnika koji želi brzo odlučiti treba li otvoriti detalje. Ocjena koristi je stručna procjena prema broju koraka, jasnoći i mogućnosti poduzimanja radnje. Nema intervjua sa sportašima ni statistike učestalosti korištenja.

| Zadatak ili značajka | Praktična korist | Ocjena i odluka |
|---|---|---|
| Odabir datuma, jučer i sutra | Brzo kretanje bez otvaranja izvornog birača datuma. | Visoka. Dodatni prikaz dugačkog datuma pomaže orijentaciji, ali dva reda zaglavlja na mobitelu troše prostor. |
| Naslov i dnevna poruka | Usmjeravaju na izvedbu, potrebu za potvrdom ili plan. | Visoka. Ako naslov i prva rečenica ponove isti zahtjev, druga rečenica ima malu dodatnu vrijednost. |
| O sažetku | Pokazuje razloge, medijane i veze na bazu. | Visoka za provjeru neuobičajenog dana. Zadani prikaz može ostati kratak. |
| Potpuni izvori i vrijeme dohvata | Objašnjava zašto dio podataka kasni. | Srednja. Vrijeme posljednjeg dohvata i vrijeme posljednjeg mjerenja lako se zamijene. Preporuka je jasnije imenovati oba vremena. |
| Ilustracija krajolika i noćna varijanta | Prepoznatljiv dnevni kontekst. | Dekorativna. Nema samostalnu analitičku korist. Zadržati uz mogućnost manjeg zaglavlja. |
| Dnevnik i osjećaj | Kratak unos bez pomicanja do detalja. | Visoka. Korisnik treba imati pristup i kad plan čeka odluku. |
| Napor aktivnosti | Povezuje subjektivnu težinu s točnim treningom. | Visoka. Treba jasno razlikovati dnevni RPE i RPE treninga. |
| San, Body Battery, noćni HRV i puls u mirovanju | Najbrži ulaz u vrijednost i kontekst promjene. | Visoka. Nedostupna današnja vrijednost mora i dalje dopuštati pregled ranije povijesti. |
| Koraci, zadnji puls i stres kao zamjene | Omogućuju da prvi red odgovara navikama korisnika. | Srednja do visoka. Kod neusklađenih vremena treba vidjeti vlastitu satnicu svakog izvora. |
| Povijest 1, 7, 28 i 90 dana | Razlikuje dnevnu varijaciju, tjedan i duži trend. | Visoka kad je pokrivenost dobra. Prazna povijest bez objašnjenja bila bi slabo korisna. Ostaviti dopunu na zahtjev. |
| Runna, upute i razlaganje dionica | Cilj se čita bez napuštanja Pregleda. | Visoka. Izvorni tekst ostaje nužan za složene i neprepoznate upute. |
| Probni termin i uvjeti | Omogućuju provjeru vremenskih uvjeta bez pomicanja plana. | Visoka prije treninga. Poslije treninga prednost imaju izvedba i analiza. |
| Odabir treninga i ručna veza | Korisnik razrješava izmijenjen ili dvosmislen plan. | Visoka uz više kandidata. Kod automatski podudarnih slučajeva dodatno potvrđivanje ne donosi korist. |
| Raspored i tri tjedna raspona | Odgovaraju na pitanja o kalendarskom tjednu, nedavnom radu i sljedećim obvezama. | Visoka. Zadržati sva tri prozora s ispisanim granicama. |
| Dijalog dana i Otvori cijeli dan | Brza provjera drugog datuma uz zadržavanje odabranog dana. | Visoka. Promjena datuma je zasebna i namjerna radnja. |
| Tijek dana, više mjernih nizova i događaji | Veže aktivnosti i opažanja uz vrijeme bez izmišljanja vrijednosti između očitanja. | Visoka. Za prazne nizove bolje je zadržati korisne događaje od praznog velikog grafa. |
| Usporedba prije, tijekom i nakon aktivnosti | Provjera stvarno dostupnih uzoraka uz aktivnost. | Uvjetna. Vrijedi samo uz dovoljno bliska mjerenja. Nedostupan uzorak treba ostaviti praznim. |
| Filtri aktivnosti, odmora, dnevnika i unosa | Smanjuju dugi popis događaja. | Mala korist na dan bez događaja određene vrste. Onemogućene prazne filtre vrijedi skloniti kad ih je više od dostupnih. |
| Analiza trčanja i povratak | Zadržava točan trening čak i za dva ista naziva. | Visoka. Jedno odredište za analizu uklanja potrebu za usporednim izvještajem u Pregledu. |
| Ciljevi, prsteni i brojčani detalji | Pokazuju ostvareni dio i ostatak za korake, vodu i intenzitet. | Visoka za brojčane detalje. Prsteni i trake na istom malom zaslonu djelomično ponavljaju informaciju. |
| Aktivna potrošnja | Omogućuje brz pogled na zabilježene kcal. | Uvjetna, posebno kod nepotpune sinkronizacije. Prehrambene odluke ostaju u Prehrani. |
| Mjerenja i zone trčanja | Daju vrijeme, strukturu sna, oporavak i udjele po zonama. | Visoka za korisnike koji provjeravaju pojedini broj. Manja za potrebe prvog pogleda pa kartica ostaje prilagodljiva. |
| Opterećenje i detalji treninga | Prikazuju sažetak i vode na dublju analizu. | Srednja do visoka. Omjer ACWR bez pojašnjenja može zbuniti početnika. |
| Prognoza dana i prognoza uz plan | Prva pokriva slobodan izbor sata, druga točno trajanje treninga. | Obje su korisne ako je razlika jasna. Na dane bez plana ostaje dnevna prognoza. |
| Postavke, sklopljenost i opcija Više | Omogućuju uklanjanje sadržaja koji se rijetko koristi i njegov privremeni povratak. | Visoka. Uređivanje drugog profila može biti nejasno bez upozorenja koje je sada uključeno. |
| Stariji sklopivi blokovi | Čuvaju specijalizirane poveznice i ranije prikaze. | Djelomično ponavljanje bez nove koristi na nekim redovima. Evidentirati korištenje prije uklanjanja bilo koje funkcije. |
| Vremenski nepotvrđeni obroci ili nasumično dodani markeri vode | Nema pouzdane koristi za usporedbu s grafom. | Izostavljeno. Datum ili vrijeme spremanja nije dovoljan dokaz trenutka konzumacije. |
| Druge kartice aplikacije | Omogućuju promjenu zadatka bez gubitka konteksta. | Visoka. Zadržati postojeće vlasništvo Prehrane, Treninga & Load i Laboratorija. |

## Odluke O1–O11 iz plana

[Odjeljak 10.2 specifikacije](PREGLED_V2_5_SPECIFIKACIJA.md) postavio je i odvojena pitanja za planiranje. Ovo su pravila koja sada vrijede u kodu.

| Odluka | Kako je provedena |
|---|---|
| O1 | Sva tri prozora polaze od otvorenog datuma. Za drugi datum nazivi se mijenjaju u „Odabrani tjedan”, „7 dana do datuma” i „7 dana poslije”. |
| O2 | Klik otvara pregled dana. Tek „Otvori cijeli dan” mijenja datum cijele aplikacije. |
| O3 | Veza određuje koje se trčanje uspoređuje. Za dovršenost po kilometraži treba dosegnuti cilj pojedinog plana. Nepoznat cilj može ostaviti omjer bez vrijednosti. |
| O4 | Revizija i jedna aktivna veza po strani. Novi sadržaj traži provjeru. Dvije snimke istog treninga ostaju zasebne. |
| O5 | Dnevnik i napor aktivnosti koriste postojeće rute. Djelomična izmjena, poništenje ocjene i brisanje cijelog sadržaja imaju odvojeno značenje. |
| O6 | Tri stvarne vremenske serije. Osobni raspon postoji za san, HRV i puls u mirovanju. Za Body Battery nema dovoljno podloge za satni referentni pojas. |
| O7 | Zone vrijede samo za trčanje. Tjedno trajanje obuhvaća sve sportske aktivnosti osim saune. Prednost ima proteklo vrijeme pa trajanje koje je prijavio izvor. |
| O8 | Traži se današnji datum i još sedam. Nedostupne satnice ne uklanjaju plan iz kalendara. |
| O9 | Dva lokalna profila po širini. Nema prijenosa postavki između adresa ili uređaja. |
| O10 | Potvrđeni događaji s vremenom mogu na graf. Kofein i alkohol koriste događaje dnevnika. Nema izvedenih vremena obroka i vode ni novih funkcija Prehrane. |
| O11 | V1 je početna inačica. Stare adrese i klasični raspored ostaju dostupni. |

## Svih 15 situacija iz V2.5

Svaki red ima zaseban test u [overview-v1.spec.ts](tests/e2e/overview-v1.spec.ts). Sat, dan, podaci sa sata i odgovori API-ja u tim su testovima kontrolirani. Provjeravaju se ključne posljedice odabira u stvarnim komponentama i eventualno prelijevanje sadržaja kartice. Širine se izmjenjuju po primjerima. Za šire tokove služe dodatni testovi. Svi primjeri prošli su u tri preglednička pogona.

| Br. | Situacija | Ključna provjera | Razlika ili dopuna u aplikaciji |
|---|---|---|---|
| 01 | Jutro nakon dobrog sna | Prikaz 48 min duljeg sna. | Usporedba ovisi o osobnoj bazi. |
| 02 | Kraći san | 1 h 42 min kraće od medijana. | Duži rasponi imaju zasebne provjere arhive. |
| 03 | Odstupanje od baze | HRV ispod i puls iznad raspona. | Prikaz opisuje podatke bez medicinskog tumačenja. |
| 04 | Lagano trčanje | Planirani sat 17:00. | Ako je trening cjelodnevni, nema izmišljenog termina. |
| 05 | Intervalni trening | Tri segmenta i otvaranje središnjeg bloka. | Ponavljanja ostaju u bloku s izvornim uputama. |
| 06 | Dužina | Tri dijela treninga od 20 km i izbor srednjeg. | Vrijeme uz trening ovisi o pokrivenosti satnicama. |
| 07 | Prije treninga | Odbrojavanje 25 minuta. | Promjena probnog sata čuva izvorni početak. |
| 08 | Nakon treninga | Odstupanje +220 m, oznaka izvora iz uputa, bez lažne satnice, RPE za točan ID. | Upis se provjerava u kontroliranom odgovoru, a zaštita spremanja i u Python testovima. |
| 09 | Više aktivnosti | Sobni bicikl u događajima uz trčanje. | Zbrajanje pojedinih sportova dodatno provjerava poslužiteljski test. |
| 10 | Odmor od trčanja | 32 minute šetnje ulaze u trajanje. | Nepotpun raspored sprečava zaključak o odmoru. |
| 11 | Večernji sažetak | Noćni motiv i otvaranje cilja koraka. | Dnevnik u aplikaciji sprema stvarni zapis tek na zahtjev. |
| 12 | Nepotpuni izvori | Vrijeme zadnjeg mjerenja 10:15. | Prekidi, jedan uzorak i nizovi različite duljine imaju zasebne provjere. |
| 13 | Nema mjerenja | Obavijest o izostanku sna i dostupnost dnevnika. | Ulaz u povijest ostaje dostupan. Broj kartica može ovisiti o preostalim podacima. |
| 14 | Sutrašnji trening | Pet kartica u zadanom profilu, raspored umjesto grafa, 20 km, bez današnjih mjerenja i upisa. | Za buduće dane prognoza može biti nedostupna. |
| 15 | Promjena plana | Istodobno dostupni provjera veze i dnevnik. Zatvaranje dnevnika bez upisa. | Potvrda, poništavanje i pohrana provjeravaju se posebno u [testu sučelja treninga](tests/e2e/overview-v1-training.spec.ts) i [testovima tjedna](tests/test_overview_week.py). |

## Provjere A01–A16 iz specifikacije

„Provjereno” ovdje označava navedeni opseg. „Djelomično” znači da za dio kriterija nemamo izravnu potvrdu. Takve provjere ostaju na [popisu rada](PREGLED_V1_TODO.md). Od toga su odvojeni implementacijski nalazi 1–11 koji su riješeni.

| ID | Provjereni put i ishod | Preostala provjera ili ograničenje |
|---|---|---|
| A01 | Izravni ulazi, navigacija, povratak iz analize i otvaranje detalja rade u testiranim tokovima. | Djelomično. Nema brojanja svakog zahtjeva pri povratku iz pozadine na stvarnom telefonu. |
| A02 | Odabrani datum upravlja sažetkom i prozorima. Testovi odbacuju susjedni datum i kasni odgovor iz povijesti. | Djelomično. Proširiti namjerno promiješani redoslijed na svaki dodatni izvor i otvorenu skicu. |
| A03 | Obje promjene sata u Zagrebu, ponovljeni sat i granice sedmodnevnog prozora imaju automatizirane provjere. | Djelomično. Ručno potvrditi ponoć uz suspendiranu aplikaciju i otvoren unos na telefonu. |
| A04 | Razlikuju se nula, izostanak, pogreška i nepotpunost. Produkcijski prikaz provjeren na neispravne brojčane oznake. | Djelomično. Nisu iscrpljene sve kombinacije stanja svih vanjskih servisa. |
| A05 | Osobne usporedbe traže dostatnu bazu. Testirani su nedostatna baza i odstupanje u oba smjera. | Djelomično. Dodati jedinstvenu tablicu provjera za svaki kvartil i proturječne vrijednosti istog datuma. |
| A06 | Rasponi, praznine, stvarna vremena, različiti završeci nizova, dohvat na zahtjev i oporavak povijesti imaju testove. | Provjereno za podržane pokazatelje. Broj poznatih dana ovisi o arhivi. |
| A07 | Više aktivnosti, ponovljeni ID, dva trčanja istog imena te analiza i povratak na točno trčanje. | Provjereno. Namjerno podijeljene snimke ostaju odvojene. |
| A08 | Cjelodnevni termini, nepotpuni ciljevi, arhiva, promjene, otkazi, ponovljeni sažetak i dva istoimena plana. | Provjereno za podržani format. Dodati primjer kad se pojavi novi oblik Runna izvještaja. |
| A09 | Spremanje odluke, ponavljanje, sukob, poništavanje i ponovna provjera nakon izmjene plana. | Djelomično. Potpuni gubitak odgovora poslije uspješnog spremanja na fizičkom uređaju ostaje za provjeru. |
| A10 | Bilješka od 450 znakova, umor 0, čuvanje ostalih polja, sukob 409 i odvojena ocjena aktivnosti. | Provjereno na izoliranim podacima. |
| A11 | Probni sat, prognoza do T+7, nepotpun kraj i nepromijenjen početak izvornog plana. | Provjereno u kontroliranim uvjetima. |
| A12 | Oštećene ili blokirane postavke, neovisni profili, skrivanje i povratak na zadano. Na produkciji su provjerene i širine 999 i 1000 px. | Provjereno u pregledniku. Privremene postavke u memoriji nestaju zatvaranjem stranice. |
| A13 | Tipkovnica, povratak fokusa nakon dijaloga, različite širine i programatski smanjene animacije. | Djelomično. Ostaju čitači zaslona, fizički dodir i povećanje teksta na uređaju. |
| A14 | Ponovni pokušaji učitavanja, pogreška prognoze i odvojena greška povijesti. Provjeren je oporavak i nakon neuspjeha učitavanja modula. | Djelomično. Potrebna je objedinjena proba 410, 429 i 503 uz prekid mreže i povratak iz pozadine. |
| A15 | Prelazak između tabova, stare adrese oporavka i povratak u Pregled. | Provjereno. V2.4 je izostavljen. |
| A16 | Svih 15 scenarija ima automatiziranu provjeru glavnog ishoda. | Provjereno prema matrici. To ne podrazumijeva da je svaki broj ili svaki korak iz oglednog HTML-a prenesen u aplikaciju. |

## Opseg provjera i dokazi

| Faza | Rezultat | Koliko je zaključak širok |
|---|---|---|
| Šira provjera prije prve aktivacije | 514 Python testova, 501 Chromium test i osam testova Prehrane u odvojenim prolazima. | Testovi koji uređuju isti profil i isti katalog trebali su vlastite baze. Široki prolaz prethodio je posljednjoj doradi povratka fokusa u WebKitu. |
| Prvo izdanje V1 | 32 ciljana testa u Chromiumu, 31 u Firefoxu i 31 u WebKitu. [Prva aktivacija](releases/GPS-20261213-overview-v1-01/ACTIVATION.md). | Zadržani su resursi prethodne verzije. Dodane su tri tablice. U trenutku usporedbe svih 49 ranijih tablica bilo je bez promjena. |
| Ispravljena V1 | 522 Python testa. Svelte provjera bez grešaka i upozorenja. Uspješna izgradnja. 98 ciljanih provjera u Chromiumu, 40 u Firefoxu i 40 u WebKitu. | To su zasebna izvršavanja po pogonima. Dio slučajeva ponavlja se između pogona i između kandidata. Široki Chromium prolaz nije u cijelosti ponovljen nakon korekcija. |
| Stvarni podaci u memoriji | Provjerena dva protekla tjedna te idući. Ponovna primjena usklađivanja ne proizvodi dodatne upise na već usklađenoj kopiji. | Ista arhiva na dan provjere. Podaci iz nje nisu pretvoreni u javne testne primjere. |
| Druga aktivacija | Po 164 aktualne datoteke i 39 dodatnih datoteka prethodnog izdanja provjereno je na obje adrese. Oba ranije otvorena prozora prošla su odgođeno otvaranje modula i ponovno učitavanje. | Za provjeru starih kartica korišteni su stvarni resursi i kontrolirani odgovori API-ja. Stvarni API provjeren je zasebno. [Zapis izdanja](releases/GPS-20261213-overview-v1-02/ACTIVATION.md). |
| SQLite pri drugoj aktivaciji | 52 tablice, 51 nepromijenjena, razlika samo u `overview_plan_history` s istim brojem redaka. Nema izgubljenih ključeva ni povreda stranih ključeva. Verzija sheme 21. | Usporedba za trenutak aktivacije. Kasniji redoviti dohvat podataka može osvježiti predmemoriju i vrijeme posljednjeg uvoza. |
| Završna korisnička provjera | Chromium je uspješno izvršio 23 koraka lokalno i 22 kroz privatni HTTPS. Svih osam kartica, četiri pokazatelja i tri mjerna niza bila su dostupna. | Na širinama 320, 390, 836, 999, 1000, 1024 i 1440 px nije zabilježeno vodoravno prelijevanje provjerenih kartica i traka. Nema zabilježenih JS, API ili mrežnih pogrešaka pri učitavanju resursa u završnim prolazima. |

**Što je stvarno otvoreno.** Objašnjenje sažetka, četiri pokazatelja, dodatni rasponi HRV-a na računalu, dnevnik, raspored i izvorne upute, tri tjedna raspona s dijalogom dana, vremenska crta, sva tri cilja, četiri podkartice mjerenja i tjedne zone, satna prognoza, postavke, sklapanje kartica i trake, izbornik kartica i detaljni blok. Na računalu je provjeren i prijelaz kroz sva četiri glavna taba.

Oba su prikaza dodatno prošla zadnja mjerenja triju nizova, otvaranje i zatvaranje ocjene napora, analizu i povratak na isti ID, sutrašnji plan s prognozom i povratak na današnji sažetak. U prvoj dodatnoj skripti odabir je pretpostavio nepromjenjiv broj isključenih serija i postojanje padajućeg izbornika za samo jedno trčanje. To je zaustavilo i sljedeći korak. Nakon usklađivanja provjere s brojem aktivnosti i stalnim redoslijedom gumba oba su prolaza završila uspješno. Aplikacija nije mijenjana radi te provjere.

**Brzina.** Od početka otvaranja do prvog prikaza sažetka i kalendara prošlo je oko 4,08 i 4,10 s lokalno, odnosno 0,93 i 0,94 s u sljedećem prolazu preko privatne adrese. To su dva uzastopna opažanja, s različitim širinama zaslona i mogućim utjecajem predmemorije. Iz njih se ne može pouzdano usporediti brzina veza niti zaključiti tipična latencija. Vite i dalje prijavljuje izlazne pakete veće od 500 kB. U Python provjeri ostaju upozorenja uz Starlette TestClient i čišćenje simulirane HTTP pogreške 429.

**Granice i privatnost.** Provjere u produkciji blokirale su zahtjeve koji mijenjaju korisničke zapise. Čitanje izračuna odluke o treningu preko POST-a bilo je dopušteno. Nisu poslane probne bilješke, RPE, potvrde ni poništenja. Redoviti dohvat izvora i održavanje lokalne arhive mogu dovesti do internih upisa. Produkcijska je provjera izvedena u automatiziranom Chromiumu s blokiranim service workerom u odvojenom kontekstu. Mobilni prikaz je emuliran. Nisu provjereni fizički telefon, samostalna instalirana PWA s mrežom u prekidu, stvarni čitač zaslona ni ponašanje nakon višesatnog mirovanja. Snimke zaslona, sirovi odgovori, sigurnosne kopije i privatne adrese ostali su izvan Gita.

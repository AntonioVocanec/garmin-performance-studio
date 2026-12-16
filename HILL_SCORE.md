# Hill Score V2 · Trening & Load

Panel **Trening & Load → Hill Score** (`#hill-score`) učitava stvarni zadnji 90-dnevni prozor, neovisno o datumu ostalih kartica. Rezultati se prikazuju isključivo iz Garmin Connecta. Lokalni odabir dana, sporta i aktivnosti služi analizi te ne mijenja Garmin podatke. Ručni unos i ogledni podaci ostaju u zasebnim offline datotekama.

## Lokalna proba za grupu Izvedba

[Osobna verzija za otvaranje s diska](build/Hill-Score-V2.html) i [ogledni primjer](build/Hill-Score.html) rade bez poslužitelja. Ne dijeli osobni HTML ni snimke zaslona. U ovoj kopiji `node scripts/hill-preview.mjs --personal --cache` koristi već preuzetu lokalnu snimku iz `tmp/hill-private/seed.sqlite3-hill.json`. Izvozi samo mjerne podatke, sažetke i relativne profile te vrijeme preuzimanja i oznake nepotpunih izvora. Bez `--cache` osobna verzija koristi `summary.json` bez vremena preuzimanja. Datum izrade datoteke ne služi kao zamjena. Za ogledni primjer pokreni `node scripts/hill-preview.mjs`.

### Upute za integraciju

1. Zadrži Hill Score kao cjelinu u grupi **Izvedba**, uključujući zaštitnu napomenu, `#hill-score`, `#hill-score-panel`, `#hill-score-root` i izravnu poveznicu. Zadrži postojeće otvaranje i montiranje komponente `HillLive`. Pri promjeni prikaza sačuvaj montirani alat kako bi se očuvali lokalni odabiri. Globalni `#date` ne određuje dan na grafu.
2. Dopusti redovne uvoze `hill.css` i `hillPersonal.css`. U osobnoj probi novog taba može se ukloniti izdvajanje `hill.css` iz paketa u `preview/personal/build.mjs` i uvjetno uključivanje tog stila u `navigation.js`. Za Hill Score više nije potrebno isključivati stilove Health Statusa. Nemoj prenositi privatni HTML u javni paket.
3. Na sintetičkim podacima ponovi `node --test tests/hill-preview.test.mjs tests/hill-personal.test.mjs` nakon izrade oglednog primjera. Za punu aplikaciju nakon izrade pokreni `pnpm exec playwright test tests/e2e/hill-score.spec.ts`. Provjeri oba redoslijeda otvaranja s Health Statusom i povratak kroz Pregled. U novoj navigaciji prilagodi samo put kojim test dolazi do alata.

### Što je sažeto ili premješteno

| Nalaz | Razlog | Izmjena |
| --- | --- | --- |
| D66 · ponovljeni odabir mjere | Kartice i četiri gumba iznad grafa birali su istu mjeru. | Odabir je spojen u kartice. Naslov grafa prati odabir, a pri prikazu sastavnice jedan gumb vraća ukupni rezultat. |
| F24 · ilustracija planine | Nema mjernu vrijednost i zauzimala je prostor na uskom zaslonu. | Smanjena je na pozadinu rezultata. Prečac vodi do stvarnog profila, koji je premješten iznad sažetka aktivnosti. |
| F25 · kalkulator nagiba | Edukativni primjer ne opisuje snimljenu aktivnost. | Oba klizača i izračun ostaju u zasebnoj sklopivoj simulaciji ispod osobne analize. |
| Zaglavlje samostalne probe | Logotip i naziv taba ponavljali su kontekst aplikacije. | Uklonjeni su iz izvoza. Ostali su izvor, datumi, oznaka offline rada i ručni unos. |

### Osvježavanje

Prvi posjet pokreće pozadinski dohvat. Poslužitelj sa spremljenom povijesti nastavlja sam nakon ponovnog pokretanja. Svake minute provjerava treba li obnoviti snimku, što radi nakon 30 minuta ili pri promjeni lokalnog dana. Otvoreni panel provjerava stanje jednom u minuti i češće za vrijeme dohvata. Gumb **Osvježi Hill Score** dopušta jedan pokušaj u minuti uz poštovanje Garminovih ograničenja. Ponavljanje nakon neuspjeha slijedi nakon pet minuta ili kasnije ako izvor traži dulju stanku.

API `GET /api/analytics/hill-score` vraća zadnju snimku, vrijeme ažuriranja, napredak i nepotpune izvore. Ako dohvat ne uspije, aplikacija zadržava zadnju dostupnu snimku i javlja pogrešku. Datum uz status odnosi se na dohvat, a na kartici je datum mjerenja. Nakon promjene datuma profili se prikazuju samo u odgovarajućem rasponu.

Privatna datoteka uz SQLite bazu ima nastavak `-hill.json` i zamjenjuje se atomarno. Sadržava sažetke i relativne visinske profile bez GPS koordinata. Prilikom uobičajenog osvježavanja ponovno se koriste ranije obrađeni profili istog računa. Novi ili promijenjeni sažeci te neuspjeli dohvat detalja traže novu obradu. Kod obuhvata manjeg od 95 % izostavlja se usporedba udjela uspona. SQLite shema se ne mijenja.

## Offline V2 s osobnom poviješću

[Privatna datoteka V2](build/Hill-Score-V2.html) prikazuje snimku zadnjih 90 kalendarskih dana. Otvara se lokalno i ne osvježava automatski. HTML sadrži podatke o treningu i pulsu u čitljivom obliku. Osobni podaci ostaju izvan javne izrade aplikacije, u lokalnim mapama `tmp/hill-private` i `build` koje Git zanemaruje.

Za ponovnu izradu s postojećom lokalnom sesijom Garmin Connect slijede naredbe za PowerShell. Datum se može zamijeniti željenim krajem razdoblja. Samo prva naredba pristupa Garminu. Svaki korak treba biti uspješan prije sljedećeg.

```powershell
py -3.14 scripts/hill_fetch.py (Get-Date -Format yyyy-MM-dd)
py -3.14 scripts/hill_analyze.py
node scripts/hill-preview.mjs --personal
node --test tests/hill-personal.test.mjs
```

Garmin daje gotove rezultate. Trkački VO₂ max pridružuje se po kalendarskom datumu i nedostajući dani ostaju prazni. Alat prema zadanim postavkama prikazuje trčanja. Dodatni filtar uključuje hodanje i planinarenje na otvorenom. Izbor datuma na grafu mijenja profil aktivnosti, a odabir aktivnosti mijenja dan na grafu. Izbor 7 ili 28 dana uključuje usporedbu s prethodnim jednako dugim razdobljem. Za 90 dana postoji samo jedno potpuno razdoblje.

Lokalna procjena upotrebljava pune dionice od 100 m, granice svakih 100 m od početka aktivnosti te medijan visina unutar ±10 m od granice. Uspon mora biti strogo veći od 2 m na 100 m. Doseg od 4 % posebno se prikazuje radi usporedbe strmijih dionica. To je lokalni prag. Segmenti s prekidima, velikim skokovima ili bez dovoljnog broja uzoraka izostavljaju se. Podjela može propustiti uspon kraći od 100 m ili razlomiti dulji uspon. Udio uspona računa se prema ukupnoj udaljenosti odabranih aktivnosti, a obuhvat prema udaljenosti analiziranih dionica.

Usporedba pulsa koristi vremenski ponderiran puls s najmanje 80 % pokrivenosti. Uparuju se dionice od 100 m iz različitih razdoblja, do 0,5 postotnih bodova razlike nagiba, 15 s/km razlike tempa i 200 m razlike položaja unutar aktivnosti. Prvi kilometar uparuje se samo s prvim kilometrom. Redom se biraju najmanja odstupanja nagiba i tempa normalizirana prema tim granicama. Svako trčanje koristi se najviše jednom. Za najmanje pet parova prikazuje se medijan razlike pulsa. Ovo je opis podataka. Zagrijavanje, umor, vrijeme i ostale razlike među treninzima mogu utjecati na puls.

Sintetičke provjere segmentacije pokreće `py -3.14 -m unittest discover -s tests -p test_hill_analysis.py`.

## V1 s oglednim podacima

U razvojnoj kopiji alat je u **Trening & Load → Hill Score**, odmah nakon **Moja izvedba**. Izravna poveznica je `#hill-score`. Isti Svelte prikaz radi u samostalnoj datoteci [build/Hill-Score.html](build/Hill-Score.html). Datoteka se otvara s diska, bez poslužitelja, računa i prijave. Ostali dijelovi pune aplikacije i dalje koriste svoj uobičajeni API.

## Što govori Garmin

- Sat procjenjuje trenutačnu sposobnost trčanja uzbrdo. Obrada obuhvaća uspone pri trčanju, hodanju i planinarenju na otvorenom. Noviji treninzi imaju veći utjecaj unutar višemjesečne povijesti. Za ažurnu procjenu trkačkog VO₂ max važni su GPS i puls. [Garminova podrška](https://support.garmin.com/en-US/?faq=ZggTn4wX1K2Y72YT717qQ7)
- Snaga opisuje intenzivne napore na usponu, a izdržljivost održavanje napora tijekom duljeg uspona. Trkački VO₂ max daje kontekst aerobne sposobnosti. U pregledanim izvorima nema formule za pretvaranje tih mjera ili pojedinog uspona u bodove. [Garmin Running Science](https://www.garmin.com/en-US/garmin-technology/running-science/running-dynamics/hill-score/)
- [Hrvatski priručnik](https://www8.garmin.com/manuals/webhelp/GUID-2CD92989-7336-4BF3-96CC-50DDBD63B109/HR-HR/GUID-A805A45B-D4A6-468B-A2E4-77325B876F52.html) navodi procjenu VO₂ max iz posljednja dva mjeseca i nagib veći od 2 %. [Engleski priručnik](https://www8.garmin.com/manuals/webhelp/GUID-EA112C95-8563-4EED-AADF-2AADFBB95646/EN-US/GUID-A805A45B-D4A6-468B-A2E4-77325B876F52.html) uključuje i točno 2 %. Kalkulator prikazuje točno 2 % kao „Na pragu”. Primjer za 500 m vodoravne udaljenosti i 10 m visinske razlike daje 2 %.

| Hill Score | Zona | Boja |
| --- | --- | --- |
| 1–24 | Rekreacijski | Crvena |
| 25–49 | Izazivač | Narančasta |
| 50–69 | Trenirani trkači | Zelena |
| 70–84 | Dobri trkači | Plava |
| 85–94 | Iskusni trkači | Ljubičasta |
| 95–100 | Elitni trkači | Ružičasta |

Zone iz hrvatskog priručnika primjenjuju se samo na ukupni rezultat. Ručna nula ostaje vidljiva bez zone. Crtica označava da mjerenja nema.

## Kako isprobati

1. U primjeru odaberi 28 dana. Rezultat se od 19. studenog do 16. prosinca mijenja sa 62 na 72. Promjena je +10. Podatak postoji za 27 dana. Na 28. studenoga graf ima prekid.
2. Dodirni graf ili pomakni odabir strelicama. Brojevi iznad grafa prate odabrani dan. Promjena za razdoblje uvijek koristi prvo i posljednje dostupno mjerenje istog pokazatelja. Za jedno mjerenje razlika se ne prikazuje.
3. Odaberi **Unesi sa sata**. Upiši datum i ukupan rezultat. Snaga, izdržljivost i trkački VO₂ max su opcionalni. Svaki datum može imati jedan zapis. Za usporedbu izaberi noviji završni datum i razdoblje koje obuhvaća oba mjerenja.
4. Odaberi **Prikaži primjer** za povratak na oglednu povijest. Ručni podaci dostupni su preko **Moji unosi** do ponovnog učitavanja stranice. Nema spremanja na disk ni slanja unosa poslužitelju.

## Provjera i kasnija integracija

Iz korijena projekta s instaliranim ovisnostima i Playwright Chromiumom može se ponoviti izrada samostalne datoteke i test bez mreže.

```powershell
node scripts/hill-preview.mjs
node --test tests/hill-preview.test.mjs
```

Integracijski testovi u `tests/e2e/dashboard.spec.ts` provjeravaju oba načina ulaska i neovisnost glavnog datuma. Za njih je potrebna izgrađena razvojna aplikacija s testnim API odgovorima.

Trkački VO₂ max ima vlastiti datum mjerenja. Nedostupnost Hill Scorea ne mijenja status ostalih metrika treninga.

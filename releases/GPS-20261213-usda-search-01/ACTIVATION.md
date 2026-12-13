# GPS-20261213-usda-search-01 · USDA pretraga

Aktivirano 13. prosinca 2026. Prethodna verzija GPS-20261213-overview-v11-03 uključuje aktualni Pregled V1.1.

- Promjena pretrage je u `fd570a6b339b3632bfa2edd9edb539d8fd41fb46`. Provjereni izvor izdanja je `1d8c611da3776cf05d76a8e1a902a675e2ac0105`. Drugi commit prilagođava samo test povratka iz dnevnika na Pregled V1.1.
- Za poznate opće nazive na hrvatskom i engleskom uzimaju se i odgovarajući USDA Foundation i SR Legacy zapisi. Dodatni upit ima vremensko ograničenje od četiri sekunde. Uspješni dodatni rezultati za unaprijed definirane upite čuvaju se u memoriji jedan sat. Ako dopuna ne uspije, ostaju osnovni rezultati.
- Nakon podudaranja namirnice prednost imaju generički zapisi s energijom i tri glavna makronutrijenta, zatim s vlaknima i više različitih podržanih mikronutrijenata. Izričita nula se broji. Prazne, nevaljane i proturječne vrijednosti ne povećavaju broj. Redoslijed izjednačenih rezultata ostaje stabilan.
- Upit za specifičan proizvod ne proširuje se drugom namirnicom. Točan barkod ima prednost među vraćenim rezultatima. Pregled i uvoz ostaju vezani uz jedan odabrani FDC ID. Odabir varijante poput masnoće mlijeka ili obogaćivanja ostaje korisniku.
- Broj mikronutrijenata odnosi se na pretragu. [USDA FoodData Central](https://fdc.nal.usda.gov/api-guide/) izlaže zasebne odgovore za pretragu i detalje. U provjerenom slučaju energetskog gela pretraga je vratila osam podržanih vrijednosti, a izvorna deklaracija sedam. Oznaka ≥ ostaje kad podatak stvarno nedostaje.

## Provjera

- Nakon integracije Pregleda V1.1 prošao je 561 Python test. Svelte provjera završila je bez pogrešaka i upozorenja. Neovisna izgradnja potvrdila je svih 164 datoteke. Jedna ranija ponovna izgradnja imala je drukčije nazive dijela paketa. Za QA i isporuku korišten je isti provjereni dist.
- Chromium je obuhvatio 257 različitih scenarija iz Prehrane, zaliha, dodataka i Pregleda V1.1. U zajedničkom pokretanju prošlo ih je 249. Šest je prošlo u zasebnim bazama i jedan u zasebnoj provjeri rada izvan mreže. Za povratak iz dnevnika stari test tražio je uklonjeni element Pregleda. Nakon usklađivanja datuma testnih mjerenja i provjere iste vrijednosti na aktualnom prikazu prošao je u sva tri preglednika.
- Firefox je prošao 35 ciljanih scenarija, WebKit 12. WebKit provjera uklanjanja pitanja u analizi trčanja prošla je pri ponavljanju. Ranijih 530 Chromium provjera odnosilo se na prethodno polazište. Fizički uređaj ostaje OPEN.
- Na spremljenim javnim odgovorima za 23 opća upita provjereni su rangiranje i predmemorija. Za punomasno mlijeko prvi rezultat ima 25 umjesto 6 podržanih mikronutrijenata, za šećer 26 umjesto 1, za zobene pahuljice 25 umjesto 5. Rezultati USDA pretrage mogu se mijenjati.
- Na svakoj produkcijskoj adresi provjereni su health, 164 aktivne datoteke i 40 dodatnih resursa prethodne verzije. Ranije otvorena kartica sačuvala je unos i učitala odgođeni modul. U pregledniku su na širinama 320, 390 i 862 px provjereni rezultati pretrage, a provjereni su i pregled deklaracije po barkodu, dnevnik, dodaci i trendovi. Bez pogrešaka konzole i bez probnih upisa u Prehranu.
- Na svakoj adresi provjereno je devet stvarnih USDA pretraga. Pet cijelih pregleda deklaracija ostalo je identično stanju prije isporuke. Zbrojevi za 23 datuma podudaraju se prije i poslije promjene.
- SQLite v21, integritet uredan, bez povreda stranih ključeva ili izgubljenih ključeva. Od 52 tablice 45 je ostalo identično. U sedam tablica promijenila su se samo vremena sinkronizacije.

## Povrat

Provjerena kopija baze, stari izvor i oba paketa su u lokalnom direktoriju `backups/GPS-20261213-usda-search-01/`. Za povrat aktivnog izdanja iz korijena produkcije pokreni `py -3.14 backups/GPS-20261213-usda-search-01/deploy.py rollback`. Postupak vraća prethodnu ulaznu stranicu i Python modul, ponovno pokreće postojeći zadatak i provjerava prethodne resurse. Ne vraća bazu preko novih unosa. Naknadno uskladi Git s povratom.

[Manifest](release-manifest.json) · [Rezultati](verification.json)

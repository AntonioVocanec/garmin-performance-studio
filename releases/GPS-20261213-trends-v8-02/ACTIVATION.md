# GPS-20261213-trends-v8-02

Aplikacijski commit `8271fe1d594e609d85ff450f2388db3fb0f8383f` uključuje prethodno aktivno izdanje `GPS-20261213-run-analysis-01` i njegov verifikacijski commit `c7f152f7d3e3621784a8bc33fb8bfe03e772e8fa`. Nakon završne provjere aplikacije u Git se dodaje samo evidencija isporuke. Priprema oznake `GPS-20261213-trends-v8-01` zaustavljena je kad je provjera utvrdila promjenu produkcijskog izdanja.

## Prehrana → Trendovi

Energija i sastav prehrane objedinjuje razdoblje, potvrđene ili sve dane, dnevnu potrošnju i tjelesnu masu s vaganjima i ciljem. Analiza prikazuje prosjeke, izbor nutrijenta i datuma, izračun po obrocima i grafikone. Usporedba s jednako dugim prethodnim razdobljem učitava se na zahtjev. Za nju se uzimaju samo završeni, potvrđeni dani s usporedivim unosom i potrošnjom.

Zamjena obroka koristi spremljene recepte iz Kuhinje. Količina se određuje prema istim kalorijama, jednoj ili dvjema porcijama ili cilju proteina. Od datumskog zbroja oduzima se cijeli odabrani obrok i dodaje prikazana količina recepta. Usporedba kroz razdoblje zadržava tu količinu i koristi ciljeve svakog potvrđenog dana. Simulacija ne sprema izmjene u dnevnik, recepte ili zalihe.

## Vlakna

Izričita vrijednost 0 g ima potpunu pokrivenost. Uvoz prihvaća i nulu s deklaracije za poznatu masu porcije kada nema vrijednosti za USDA 1079. Pri čitanju starijih zapisa uzimaju se samo međusobno suglasne vrijednosti iz iste spremljene deklaracije s odgovarajućom osnovicom. Izvorna se deklaracija i dnevnik ne prepisuju.

Kad vrijednost izostaje, poznati zbroj ostaje odvojen od procjene. Za provjerene identifikatore, nazive, vrstu zapisa, jedinice i stanje namirnice koriste se odgovarajući USDA SR Legacy zapisi. Referentni doprinos dobiva se množenjem grama stvarno utrošene namirnice po porciji s vlaknima na 100 g i dijeljenjem sa 100. U prikazu recepta i simulaciji procjena se koristi uz oznaku ≈ samo ako svi nedostajući sastojci imaju odgovarajuću referencu. Bez odgovarajuće reference podatak ostaje nedostupan. Nisu promijenjeni prehrambeni ciljevi ni pravila za ugljikohidrate.

## Provjere

- Na završnom paketu prošlo je 412 backend testova. Svelte i TypeScript završili su bez pogrešaka i upozorenja. Vite i dalje javlja upozorenje o veličini paketa ECharts. Ponovljena izgradnja i isporučeni sadržaj odgovaraju provjerenom paketu prema SHA-256 za svih 161 datoteku.
- Popis od 430 Chromium scenarija uspoređen je po datoteci i nazivu s uspješnim rezultatima. Od 424 scenarija u zajedničkom pokretanju, 423 su prošla odmah. Provjera spremanja AI budžeta prošla je pri ponavljanju. Šest scenarija koji ovise o početnom stanju profila, obroka i kataloga prošlo je u zasebnim bazama. Dodatno su prošle 44 ciljane Firefox i 7 WebKit provjera. U WebKitu je za sintetičke odgovore isključen service worker.
- U produkciji su lokalno i preko Tailscalea potvrđene sve 161 datoteke i dodatnih 40 resursa prethodne verzije. Nakon ponovnog pokretanja poslužitelja ispravni su zdravstveni odgovor, prethodno otvorena kartica, zadržana pretraga i odgođeno učitavanje modula.
- Chromium je na obje adrese provjerio dnevnu potrošnju, tjelesnu masu, filtre, grafikone, vlakna s izvorima, simulaciju sa svakim spremljenim receptom, povratak na dan i povijest preglednika. Provjeren je raspored na širinama 320, 390, 862 i 1366 px. Nije bilo pogrešaka konzole, HTTP pogrešaka ni upisa u Prehranu. Ponovni izračun doprinosa iz referenci provjeren je na obje adrese.
- SQLite kopija i aktivna baza prošle su provjere integriteta i stranih ključeva. Shema je ostala na verziji 21. Od 49 tablica 44 su ostale identične. U ostalima su se promijenile samo vremenske oznake sinkronizacije. Nema izgubljenih ključeva niti izmjena nutritivnih zapisa.
- Fizički uređaji ostaju OPEN. Za ručnu provjeru na telefonu otvori Trendove, odaberi vlakna i izvor, otvori zamjenu, pretraži recept, promijeni količinu i vrati se na izvorni dan. Provjeri tipkovnicu, zadnju akciju iznad navigacije i povratak nakon prelaska u pozadinu.

## Povrat

Privatna mapa `backups/GPS-20261213-trends-v8-02/` sadrži prethodni izvor, HTML, provjereni manifest prethodnog izdanja, obje arhive frontenda, binarni diff, potrebne dodatke i provjerenu SQLite kopiju `before.sqlite3`. Za povrat dok je ovo izdanje aktivno iz produkcijske mape pokreni `py -3.14 backups/GPS-20261213-trends-v8-02/deploy.py rollback`. Postupak provjerava verzije, vraća prethodne poslužiteljske datoteke i HTML, pokreće postojeću zakazanu zadaću i provjerava obje adrese. Stari resursi ostaju dostupni otvorenim karticama. Zatim provjeri preglednik, integritet baze i Git uskladi povratnim commitom. Baza ostaje aktivna sa svim naknadnim unosima.

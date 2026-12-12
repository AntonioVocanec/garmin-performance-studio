# Trendovi V3 · detalj izračuna vlakana

**GPS-20261212-nutrition-trends-v3-02** · izvor `80659653d664bb3ec9917afec8b160c0bbed2824` · [Prethodno izdanje i metodologija V3](../GPS-20261212-nutrition-trends-v3-01/ACTIVATION.md).

[Manifest i SHA-256](release-manifest.json) · [Rezultati provjere](verification.json)

**Prehrana → Trendovi → Vlakna** prikazuje dane koji dosežu cilj prema zapisima i dodatne dane koji bi ga dosegnuli uz procjenu. Poznati dio u pregledu ostaje donja granica, zaokružena naniže. Detalji prikazuju sastavnice izračuna s do dvije decimale. Procjena ukupnog unosa računa se iz punih vrijednosti. Nazivi sastojaka u sažetku su na hrvatskom, a detalji pokazuju izvorne nazive i poveznice na USDA. Izvorni dnevnici, recepti, ciljevi i polja koja nedostaju ostaju netaknuti.

## Provjera isporučenog builda

- Provjera tipova bez pogrešaka i upozorenja. Dvije produkcijske izgradnje s istim kontrolnim zbrojevima. U izoliranom QA okruženju prošla su 332 backend testa. U 12 ciljanih Playwright paketa prošla su 82 scenarija u Chromiumu i 82 u Firefoxu. Za V3 uključene su širine 320, 360, 390, 430, 768, 862 i 1366 px. Fizički uređaj ostaje OPEN.
- Lokalna i Tailscale adresa vratile su ispravne kontrolne zbrojeve svih 159 datoteka i 31 resursa specifičnih za raniju verziju. Provjera čitanjem potvrdila je odabir dana, šest nutrijenata, usporedbu s ciljem i po količini, prikaz izvora i sastavnica procjene, privremeno izdvajanje dana, povratak u Moj dan te odgođeno učitavanje u staroj kartici. Na obje adrese po jedno čitanje sažetka za tjedan, bez dodatnog čitanja potrošnje.
- Promjena sučelja bez migracije ili ponovnog pokretanja poslužitelja. Integritet SQLite uredan, bez kršenja stranih ključeva. Provjereno 49 tablica, potpuno jednakih 44. Ostale promjene obuhvaćaju samo vremena osvježavanja. Nema izgubljenih ključeva.
- Sigurnosna kopija je u `backups/GPS-20261212-nutrition-trends-v3-02/`. Za povrat dok je ovo izdanje aktivno iz produkcijskog korijena pokrenuti `py -3.14 backups/GPS-20261212-nutrition-trends-v3-02/deploy.py rollback`. Povrat vraća prethodni HTML uz zadržane resurse i provjerava obje adrese. Za povrat cijelog V3 potom slijediti postupak prethodnog izdanja. Uskladiti Git zasebnim povratnim commitom. Bazu zadržati na aktualnom stanju radi novih unosa.

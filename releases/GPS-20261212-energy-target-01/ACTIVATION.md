# Dnevni cilj i tjedni trend energije

Izdanje **GPS-20261212-energy-target-01** · izvor `9b459557fab2708ec38dd233851e14cdfb096dcd` · prethodno [**GPS-20261212-energy-balance-01**](../GPS-20261212-energy-balance-01/ACTIVATION.md).

[Manifest i SHA-256](release-manifest.json) · [Rezultati provjere](verification.json)

## Prikaz

U **Prehrana → Moj dan** ostaju tri prstena za unos, dnevni cilj i odstupanje. Uklonjen je preklopnik između cilja i bilance, kao i zaseban sedmodnevni prikaz s vlastitim dohvatom.

U **Prehrana → Trendovi → Unos i potrošnja · 7 dana** jedan graf prikazuje unos, Garminovu potrošnju i cilj. Ispod njega otvara se tablica s dnevnom bilancom i stanjem dnevnika. Isti se podaci mogu izvesti u CSV. Na uskom zaslonu datum i stanje dnevnika nalaze se iznad vrijednosti. Dulja razdoblja zadržavaju svoje grupiranje.

Energetski trendovi koriste evidentirane kalorije i isključuju nerealizirane planove. Svaki prosjek ima vlastiti broj dostupnih dana. Dnevna bilanca može biti privremena, a zbroj uključuje samo potvrđene, završene dane s poznatim unosom i potrošnjom. Stvarna nula ostaje različita od nedostajuće vrijednosti.

## Provjera i povrat

- Izolirani QA, provjera tipova, produkcijski build i ponovljena izgradnja s identičnim SHA-256. Ciljani Playwright paketi prošli su u Chromiumu i Firefoxu, po 57 testova. Provjereni su i prikaz na 320 i 390 px, datumi, poništavanje unosa, izvoz i povratak iz Trendova. Fizički uređaj ostaje OPEN.
- Lokalna adresa i Tailscale poslužili su svih 159 datoteka iz manifesta i 37 resursa specifičnih za prethodni build. Provjereni su povratak na Moj dan, datum, prikaz obiju kartica i broj čitanja. Nema novog zahtjeva za potrošnju za tjedni prikaz.
- Bez promjene sheme ili ponovnog pokretanja poslužitelja. SQLite integritet uredan, bez prekršaja stranih ključeva. Usporedba svih 49 tablica s kopijom prije aktivacije nije pokazala razlike.
- Lokalna kopija je u `backups/GPS-20261212-energy-target-01/`. Za povrat ovog izdanja provjeriti da HTML i dalje pripada ovom izdanju pa iz korijena produkcijske kopije pokrenuti `py -3.14 backups/GPS-20261212-energy-target-01/deploy.py rollback`. Postupak vraća prethodni HTML uz zadržane resurse i provjerava obje adrese. Povrat izvornog koda evidentirati zasebnim Git revertom aplikacijskog commita. Bazu ne vraćati zbog promjene sučelja.

# GPS-20261213-usda-catalog-01

Aktivirano 13. prosinca 2026. Aplikacijski commit `ba60cba3c2ce0c813c69e3e3b9484f0627e6d47d` slijedi `eae88a971d6143e0f9abf4d92efea85d1a74690f` i izdanje `GPS-20261213-run-checkpoints-02`. Manifest bilježi i postojeće lokalne datoteke potrebne za build.

## Povezivanje kataloga

Revizija je obuhvatila 103 aktivne namirnice. Za 24 generička zapisa Foundation i Survey (FNDDS) provjereni su identitet, oblik i priprema te odgovarajući zapisi USDA SR Legacy na 100 g. Od 217 dodatnih vrijednosti mikronutrijenata 81 je izričita nula u drugom izvoru. Sačuvane su sve izvorne deklaracije, među njima 31 Branded i ukupno 373 poznate nule u aktivnom katalogu. Za ostale namirnice nema nove poveznice. Arhivirane namirnice nisu bile predmet povezivanja.

Veza je određena ID-jem i metapodacima provjerenog izvora. Katalog prikazuje dopune odvojeno s poveznicama na oba izvora. Vrijednosti su procjene za nove unose, izračun recepata i nove pripreme. Prednost imaju deklarirane vrijednosti. Nema izmjena spremljenih deklaracija, ranije pripremljenih porcija, dnevnika, ciljeva ili sheme baze. Nepoznati i neusporedivi podaci ostaju nedostupni. Izvori su dostupni u [FoodData Central](https://fdc.nal.usda.gov/data-documentation/).

## Provjere

- Na kopiji baze samo za čitanje provjerene su sve dopune prema izvornim podacima USDA. U devet od deset recepata postoje dodatne procjene, a sastojci, makronutrijenti, vlakna i kalorije ostali su jednaki.
- Prošlo je 567 Python testova, provjera tipova bez upozorenja i produkcijski build. Jedan neovisni build imao je različite hashove, a sljedeći je ponovio svih 164 provjerenih hashova. Isporučen je upravo testirani build.
- Chromium je obuhvatio 258 različitih scenarija za prehranu, zalihe, dodatke i Overview v1. U zajedničkom prolazu prošao je 251 scenarij, šest na zasebnim bazama i jedan izvanmrežni u vlastitoj konfiguraciji. Ciljano je prošlo 35 Firefox i 12 WebKit scenarija. Fizički uređaj ostaje OPEN.
- Lokalno i preko Tailscalea prošli su health, 164 resursa izdanja te 40 dodatnih resursa prethodne verzije na svakoj adresi. Stari otvoreni tab zadržao je pretragu i mogao naknadno učitati modul. Pregledničke provjere bez upisa u prehranu obuhvatile su katalog, dnevnik, dodatke i trendove. Uspoređene su deklaracije, recepti i 369 dnevnih zbrojeva iz 107 unosa tijekom 23 dana, uključujući 12 doprinosa dodataka. Nije bilo promjena povijesnih zbrojeva.
- SQLite kopija i aktivna baza prošle su provjere integriteta i stranih ključeva. U 52 tablice nema izgubljenih ključeva. Promjene su ograničene na vremenske oznake osvježavanja u sedam tablica izvan prehrane.

## Povrat

U produkcijskom korijenu nalazi se provjerena kopija `backups/GPS-20261213-usda-catalog-01/before.sqlite3`, prethodni izvor, manifest i frontend. Za povrat ovog izdanja prije sljedećih nadogradnji pokreni `py -3.14 backups/GPS-20261213-usda-catalog-01/deploy.py rollback`. Postupak vraća prethodni aktivni HTML i Python module uz restart i provjeru resursa na obje adrese. Baza i kasniji unosi ostaju sačuvani. Nakon povrata zasebno uskladi Git i evidentiraj aktivnu verziju.

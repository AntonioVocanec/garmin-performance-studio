# GPS-20261213-usda-history-01

Aktivirano 13. prosinca 2026. Aplikacijski commit `e6041e00b937dc1735434bbc7d4dfed7f37ba91a` slijedi `2254f65344942018e9c55b779d7d66bf51d9f0b0` i izdanje `GPS-20261213-run-verdict-01`. Manifest uključuje postojeće lokalne datoteke potrebne za build.

## Povijesni prikaz

Dnevnik i trendovi koriste isti izračun. Pri čitanju pojedinačne namirnice provjerava se ID namirnice i nutritivne verzije te podudarnost spremljenog izvora i metapodataka. Dopune se primjenjuju samo na provjerene generičke USDA zapise. Recepti koriste tadašnje sastojke i pripadajući broj porcija, a pripremljeni obroci sastojke stvarne pripreme. Potpuni iznosi i izričite nule imaju prednost. Kad je poznat samo dio recepta, dopunjava se nepokriveni dio uz provjeru pokrivenosti. Procjene se prikazuju s USDA poveznicama. Ostale usporedbe ostaju odvojene od zbroja.

Prikaz ne zapisuje promjene u bazu. Usporedba dnevnika na kopiji baze samo za čitanje obuhvatila je 107 evidentiranih unosa tijekom 23 dana. Dopune su poboljšale 21 izravni unos i 26 unosa recepata. Dodane su 182 prethodno odsutne vrijednosti i poboljšano je 240 djelomičnih iznosa po unosima. Broj nedostajućih vrijednosti pojedinih sastojaka pao je s 5002 na 4468. Od 369 dnevnih zbrojeva i dalje je 311 djelomično. Poznati dio može se povećati i kada još nema podataka za sve sastojke.

## Provjera

- Prošao je 571 backend test, provjera tipova bez pogrešaka i upozorenja te produkcijski build. Ponovljeni build odgovara provjerenom po svim hashovima.
- Chromium je obuhvatio 259 različitih scenarija prehrane, zaliha, dodataka i Overview v1. U zajedničkom prolazu prošla su 252, šest na zasebnim bazama i jedan izvanmrežni u vlastitoj konfiguraciji. Ciljano je prošlo 36 Firefox i 13 WebKit scenarija. Fizički uređaj ostaje OPEN.
- Lokalno i preko Tailscalea provjereni su health, 164 resursa izdanja i 39 dodatnih resursa prethodne verzije. Tab otvoren prije aktivacije zadržao je pretragu i mogao učitati odgođeni modul. Pregledničke provjere bez upisa u prehranu obuhvatile su povijesni selen, USDA izvore, promjenu datuma, dodatke, katalog i trendove.
- Obje produkcijske adrese podudaraju se s rezultatima na kopiji baze za svih 23 dana, uključujući pojedinačne doprinose, oznake i podatke koji nedostaju. Provjereno je 12 doprinosa dodataka. Izvorne deklaracije, sastojci i makronutrijenti recepata sačuvani su.
- SQLite kopija i aktivna baza prošle su provjere integriteta i stranih ključeva. U 52 tablice nema izgubljenih ključeva. Promjene su ograničene na vremenske oznake osvježavanja u sedam tablica izvan prehrane.

## Povrat

U produkcijskom korijenu nalazi se provjerena kopija `backups/GPS-20261213-usda-history-01/before.sqlite3`, prethodni izvor, manifest i frontend. Za povrat ovog izdanja prije sljedećih nadogradnji pokreni `py -3.14 backups/GPS-20261213-usda-history-01/deploy.py rollback`. Postupak vraća prethodni aktivni HTML i Python modul uz restart i provjeru resursa na obje adrese. Baza i kasniji unosi ostaju sačuvani. Nakon povrata zasebno uskladi Git i evidentiraj aktivnu verziju.

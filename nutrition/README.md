# Prehrana

## Osnova AI recepta

Za novo jelo prazna poruka zadano otvara Kartice. Unos teksta odabire Tekst, a ručni izbor načina ima prednost. Postavka automatskog otvaranja pamti se u pregledniku. Kartice predlažu da izostaviš do dvije prepoznate osnove prethodnog jela iz istog razgovora. „Sve osnove” dopušta vraćanje svake namirnice. „Preskoči” i „Tekst” šalju upit bez odabira i izuzeća s kartica. „Doradi recept” izričito uključuje prethodni prijedlog. Za stvarno slanje i dalje treba potvrditi pregled.

`POST /api/nutrition/ai/preview` prima neobvezni `chat.bases`. Polje `use` prihvaća do dvije osnove. Polje `avoid` sadrži osnove koje treba izostaviti. Vrijednosti su jedinstveni identifikatori iz `ai-recipe-preferences.json`, bez preklapanja. Obje se liste izostavljaju zajedno s objektom ako nema izbora. Uz `includeRecipe: true` osnove nisu dopuštene.

Pregled, generiranje i provjera prijedloga koriste iste nazive iz kataloga. Izbor vrijedi za jedan upit i čita se iz postojećeg pregleda te poruke u povijesti. Prepoznavanje naziva sastojaka može propustiti sinonim ili složeni sastojak. Upozorenje o odstupanju služi za ručnu provjeru. Ograničenja iz profila i provjere zaliha i dalje vrijede. Testovi su u `tests/test_nutrition.py` i `tests/e2e/nutrition-ai-bases.spec.ts`.

## Izbor recepta u dnevniku

`GET /api/nutrition/recipes/choices` vraća aktivne recepte poredane po nazivu. Svaka stavka u `data` sadrži `versionId`, `name`, `portions` i `perPortion`. Dnevnik sprema odabrani `versionId`. Izračun po porciji koristi deklaracije sastojaka iz te verzije i zadržava razliku između nule i nepoznate vrijednosti. Čitanje popisa ne traži cijene ni podatke o pripremi.

`GET /api/nutrition/recipes/versions/{version_id}` vraća detalje odabrane verzije. `GET /api/nutrition/recipes` zadržava puni odgovor za planiranje i pripremu obroka. Grupno čitanje koristi cijene iz istog zahtjeva. Potvrde su u `tests/test_nutrition.py` i `tests/e2e/nutrition-quick-log.spec.ts`.

## Lokalna pretraga namirnica

Automatska pretraga koristi lokalne izvore. [Matvaretabellen 2026](data/matvaretabellen-2026/README.md) uključuje oba javna arhiva i njihove kontrolne zbrojeve. Testovi pružatelja hrane rade bez mreže i bez korisničke baze.

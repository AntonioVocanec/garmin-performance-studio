# Prehrana

## Izbor recepta u dnevniku

`GET /api/nutrition/recipes/choices` vraća aktivne recepte poredane po nazivu. Svaka stavka u `data` sadrži `versionId`, `name`, `portions` i `perPortion`. Dnevnik sprema odabrani `versionId`. Izračun po porciji koristi deklaracije sastojaka iz te verzije i zadržava razliku između nule i nepoznate vrijednosti. Čitanje popisa ne traži cijene ni podatke o pripremi.

`GET /api/nutrition/recipes/versions/{version_id}` vraća detalje odabrane verzije. `GET /api/nutrition/recipes` zadržava puni odgovor za planiranje i pripremu obroka. Grupno čitanje koristi cijene iz istog zahtjeva. Potvrde su u `tests/test_nutrition.py` i `tests/e2e/nutrition-quick-log.spec.ts`.

## Lokalna pretraga namirnica

Automatska pretraga koristi lokalne izvore. [Matvaretabellen 2026](data/matvaretabellen-2026/README.md) uključuje oba javna arhiva i njihove kontrolne zbrojeve. Testovi pružatelja hrane rade bez mreže i bez korisničke baze.

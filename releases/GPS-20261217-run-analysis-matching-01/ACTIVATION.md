# Analiza trčanja · automatsko povezivanje treninga

GPS-20261217-run-analysis-matching-01 · DEPLOYED & VERIFIED · 2026-12-17T13:34:27.885953+01:00

Prethodno izdanje `GPS-20261217-training-load-v31-01` · Git `9c99b4ba599cd9080941f6050814a4995a55942c`. Implementacija `be1a8aecf65e9366b8d3080320304f8b50a8ba05`. SHA-256 [manifesta](release-manifest.json) je `4b53cadc492baa762c6f4e047c75273144ecbfee797ee165ce848d31ba182923`.

## Opseg

Analiza trčanja na osnovi Trening & Load V3.1 prepoznaje naziv zadatka te provjerava izmjerene Garminove dionice i odmore. Jedna usporedba cijelih treninga ostaje odvojena od osobne statistike i usporedbi prehrane. Za traku vrijedi izričito uključivanje usporedbe. Nova ruta `POST /api/analytics/run-archive/segments` na zahtjev provjerava odabrani par. U lokalnu arhivu dionica sprema vrstu, granice i trajanje. Ostalih 162 putanje i SQLite 21 ostaju očuvani.

## Provjera

[Rezultati](verification.json) obuhvaćaju 938 Python i 43 Node testa, Svelte provjeru te izgradnju. U prvom paralelnom prolazu prošle su 373 od 378 provjera u preglednicima. Jedan Firefox i četiri WebKit scenarija prošli su ponavljanjem bez izmjene koda. Integracijske provjere prošle su 63/63 prije aktivacije i 63/63 s aktivnim resursima i simuliranim odgovorima. Serije se preklapaju. Šest stvarnih parova provjereno je čitanjem prije i nakon aktivacije.

Obje adrese poslužuju svih 190 resursa te 52 dodatna resursa prethodne verzije. Nakon ponovnog pokretanja servisa provjereni su API i integritet baze. Otisci 53 tablice ostali su jednaki tijekom aktivacije. Nije pokrenuta nova sinkronizacija s Garminom. Fizički uređaji i čitači zaslona nisu provjereni.

## Povrat

Lokalni paket `backups/GPS-20261217-run-analysis-matching-01` sadrži obje izgradnje, prethodne izvore, lokalni dodatak, manifest i skripte. Prije povrata provjeriti da nema novijeg izdanja ili lokalnih izmjena te provjeriti SHA-256 skripti prema manifestu. Iz glavne kopije pokrenuti `py -3.14 -X utf8 -B backups/GPS-20261217-run-analysis-matching-01/deliver.py rollback`. Postupak vraća ulazni HTML i prethodne izmijenjene backend module te ponovno pokreće servis. Za usklađenje novih i izmijenjenih izvora u Gitu potreban je zaseban obrnuti commit implementacije uz očuvanje korisničkih datoteka. Baza se ne vraća.

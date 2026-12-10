# Mjerenja i pokrivenost

Mjereno u izdvojenom QA okruženju na istom računalu, Python 3.14. Za sedam kandidata mjereno je 100 serija po 20 poziva. Prije promjene pozvana su oba smjera comparable_runs, a poslije matched_groups jednom. Vrijeme je u mikrosekundama po paru skupova. Mjerenje proširenog ugovora uključuje obje skupine, razloge, pokrivenost i šest biomehaničkih metrika. Isključuje HTTP, SQLite i iscrtavanje.

| Operacija | p50 µs | p95 µs | maks. µs |
|---|---:|---:|---:|
| Prijašnji odabir | 34.66 | 43.26 | 53.13 |
| Novi odabir | 30.84 | 38.52 | 42.02 |
| Cijeli prošireni rezultat | 166.53 | 182.91 | 199.18 |

## Sintetička razdoblja

Aktualni trening ima 10 km, 330 s/km, 140 bpm i 80 m uspona. Po jedan raniji trening za svaki dan i=1…56. Svaki sedmi je trail, svaki deveti ima 25 m više uspona. Puls je 134+i%13, tempo 319+i%23. Kadenca izostaje svakog trećeg dana, a duljina koraka svakog neparnog. Taj raspored služi provjeri algoritma.

| Dani | Metrika | Prihvaćeno / razmotreno | Isključeno | Medijan | Min–maks | Q1–Q3 | Prvi razlozi isključenja |
|---:|---|---:|---:|---:|---|---|---|
| 7 | s/km | 6/7 | 14.3 % | 322.5 | 320.0–325.0 | [321.25, 323.75] | {'subtype': 1} |
| 7 | bpm | 6/7 | 14.3 % | 137.5 | 135.0–140.0 | [136.25, 138.75] | {'subtype': 1} |
| 14 | s/km | 9/14 | 35.7 % | 324.0 | 320.0–330.0 | [322.0, 327.0] | {'subtype': 2, 'ascent': 1, 'pulse': 2} |
| 14 | bpm | 11/14 | 21.4 % | 139.0 | 134.0–146.0 | [136.5, 143.0] | {'subtype': 2, 'ascent': 1} |
| 28 | s/km | 17/28 | 39.3 % | 327.0 | 319.0–341.0 | [322.0, 335.0] | {'subtype': 4, 'ascent': 3, 'pulse': 4} |
| 28 | bpm | 19/28 | 32.1 % | 139.0 | 134.0–146.0 | [136.5, 143.0] | {'subtype': 4, 'ascent': 3, 'pace': 2} |
| 56 | s/km | 34/56 | 39.3 % | 327.5 | 319.0–341.0 | [323.0, 334.75] | {'subtype': 8, 'ascent': 6, 'pulse': 8} |
| 56 | bpm | 39/56 | 30.4 % | 139.0 | 134.0–146.0 | [136.5, 142.5] | {'subtype': 8, 'ascent': 6, 'pace': 3} |

## Produkcijske provjere

U benchmark.json su opažena trajanja posjeta četirima modulima prije i poslije objave. Svaka kombinacija preglednika i širine ima jedan prolaz po izdanju. Taj mali uzorak omogućuje provjeru rada i broja zahtjeva pri povratku, ali ne procjenu produkcijskog p95. U svim prolazima povratak u Pregled iskoristio je postojeće podatke bez zahtjeva za dashboard. Novi prikaz na produkciji provjeren je otvaranjem stvarne arhivirane aktivnosti i oba objašnjenja na lokalnoj i Tailscale adresi. Agregati u primjerima iznad potječu isključivo iz sintetičkih podataka.

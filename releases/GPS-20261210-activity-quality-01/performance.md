# Trošak validacije vremenskog niza

Python 3.14 na QA računalu. Za svaku veličinu napravljeno je 25 mjerenja nad determinističkim sintetičkim nizom, uz HR, brzinu, snagu, udaljenost i visinu svake sekunde. U istom prolazu mjeri se postojeća normalizacija grafa te zasebno dodana validacija. Vrijednosti su u ms, bez mreže i SQLitea. 4.800 redaka je isključivo stresna provjera. Pregled dana ne pokreće provjeru arhivskih aktivnosti.

| Uzorci | Graf p50 | Dodatni izračun p50 | Dodatni p95 | Dodatni maksimum | Zajedno p50 |
|---:|---:|---:|---:|---:|---:|
| 30 | 0.11 | 0.56 | 0.73 | 0.85 | 0.67 |
| 300 | 0.58 | 4.07 | 4.62 | 7.18 | 4.70 |
| 1200 | 2.21 | 16.36 | 21.82 | 22.06 | 18.53 |
| 4800 | 8.60 | 63.47 | 72.34 | 79.32 | 72.15 |

Na produkciji su provjerena četiri glavna modula i povratak uz valjanu predmemoriju. Objavljena evidencija ne sadrži privatne zapise treninga. Potpuni agregati pokrivenosti ostaju lokalni.

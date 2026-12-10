# Faza 7 · provjera prijedloga ujednačenog tempa

Prijedlozi koriste isključivo već otvoreni sažetak i graf. Na svih 11 predloženih raspona prošla je primjena izvornom metodom selected-range-speed-hr-v1. Sljedeća tablica prikazuje pune rezultate prema zamrznutim pravilima. CV je vremenski ponderirano rasipanje brzine u odnosu na srednju brzinu. Trend prikazuje relativnu promjenu prilagođenog pravca brzine kroz raspon.

## Razvojni primjeri

| Aktivnost | Redoslijed | Od–do | Trajanje | Brzina (m/s) | CV (%) | Trend (%) | Pokrivenost polovica (%) |
|---|---:|---|---|---:|---:|---:|---|
| 01 | 1 | 9:00–41:30 | 32:30 | 3.635 | 7.98 | +7.03 | 100.00 / 100.00 |
| 01 | 2 | 0:00–13:30 | 13:30 | 3.239 | 6.24 | +4.64 | 100.00 / 100.00 |
| 01 | 3 | 43:18–53:58 | 10:40 | 3.171 | 4.71 | +1.98 | 100.00 / 100.00 |
| 03 | 1 | 35:06–2:09:29 | 1:34:23 | 3.305 | 5.81 | -2.47 | 100.00 / 100.00 |
| 03 | 2 | 1:21–35:00 | 33:39 | 3.186 | 7.89 | +7.84 | 100.00 / 100.00 |
| 06 | 1 | 1:00–49:00 | 48:00 | 2.987 | 2.93 | +7.41 | 100.00 / 100.00 |
| 06 | 2 | 42:00–56:24 | 14:24 | 3.142 | 3.00 | +1.89 | 100.00 / 100.00 |

## Izdvojena provjera

| Aktivnost | Redoslijed | Od–do | Trajanje | Brzina (m/s) | CV (%) | Trend (%) | Pokrivenost polovica (%) |
|---|---:|---|---|---:|---:|---:|---|
| 05 | 1 | 0:00–1:02:06 | 1:02:06 | 3.237 | 2.94 | +0.36 | 100.00 / 100.00 |
| 07 | 1 | 2:00–1:35:35 | 1:33:35 | 2.868 | 4.70 | +7.99 | 100.00 / 100.00 |
| 08 | 1 | 1:32–1:25:32 | 1:24:00 | 3.303 | 3.43 | +7.86 | 100.00 / 100.00 |
| 08 | 2 | 1:10:32–1:49:09 | 38:37 | 3.526 | 4.08 | +7.50 | 100.00 / 100.00 |
| 02 | — | graph_extent_mismatch | — | — | — | — | — |
| 04 | — | pause_boundaries_unknown | — | — | — | — | — |

Primjer 05 pokriva gotovo ravnu brzinu tijekom cijele sesije. Primjeri 07 i 08 imaju vidljiv pozitivan trend prema gornjoj tehničkoj granici. Podaci podupiru opis brzine unutar odabranih pragova. Svrha treninga, nagib i ujednačen fiziološki napor ostaju nepoznati. U primjeru 02 os grafa odstupa od trajanja, a u primjeru 04 nedostaju granice potrebne pauze. Oba su zaustavljena prije stvaranja kandidata.

Svaki preporučeni rang slijedi trajanje, rasipanje brzine i raniji početak nakon isključenja jakog preklapanja. U lokalnom testu četiri obrasca pulsa s istim rasporedom valjanih mjerenja dala su identične odgovore. Prijedlozi ne sadrže D. Pragovi su zamrznuti prije pregleda izdvojenih aktivnosti i zadržani nakon provjere.

## Mjerenja

| Aktivnost | Točke grafa | Razmotreni rasponi | Medijan (ms) | Maksimum (ms) |
|---|---:|---:|---:|---:|
| 01 | 1102 | 2215 | 24.9 | 26.6 |
| 03 | 1135 | 5065 | 42.2 | 47.2 |
| 06 | 1139 | 1175 | 20.4 | 21.0 |
| 05 | 954 | 1484 | 19.8 | 21.9 |
| 07 | 1155 | 3827 | 32.0 | 42.4 |
| 08 | 1116 | 2278 | 26.1 | 29.7 |
| 02 | 1038 | 0 | 4.8 | 5.4 |
| 04 | 1179 | 0 | 5.2 | 5.8 |

Svaka snimka izmjerena je 12 puta. Novi vanjski pozivi za predlaganje: 0. FIT preuzimanja: 0. Dodatne usporedbe pravilnog i nepravilnog uzorkovanja nalaze se u benchmark.json. Za istih osam cijelih treninga i šest ručnih raspona sačuvani su prethodni rezultati.

## Produkcijska provjera

- tailscale, 390 px · 140 ms od klika do prijedloga, 75 ms do razloga nedostupnosti. Provjereni su unos prijedloga u polja, primjena, označavanje na grafu i povratak na cijeli trening.
- loopback, 1440 px · 155 ms od klika do prijedloga, 67 ms do razloga nedostupnosti. Provjereni su unos prijedloga u polja, primjena, označavanje na grafu i povratak na cijeli trening.

Mjerenja u pregledniku su pojedinačni produkcijski prolazi. Mobilne širine provjerene su emulacijom. Tailscale je provjeren s računala. Fizički Android nije testiran.

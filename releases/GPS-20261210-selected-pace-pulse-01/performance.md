# Faza 6 · provjera odabranog raspona

Korisnik bira **Trening & Load → Detalji aktivnosti → Tempo i puls tijekom treninga → Odabrani dio**. Granice vrijede od potvrđenog početka aktivnosti. Povratak na **Cijeli trening** vraća izvorni račun faze 5.

| Lokalni primjer | Raspon (s) | D grafa (%) | Promjena D nakon pomaka (pp) | Graf − FIT (pp) | Promjena razlike graf − FIT (pp) |
|---|---|---:|---:|---:|---:|
| case-01 | 900–2700 | 6.6282 | +0.0023 | -0.0306 | -0.0000 |
| case-01 | 91–211 | -8.3925 | -0.1630 | +0.0375 | -0.0388 |
| case-01 | 717.0–897.0 | -4.4670 | +0.0725 | -0.0897 | +0.0004 |
| case-03 | 600–2400 | -0.2349 | +0.0062 | +0.0042 | -0.0034 |
| case-06 | 301–1201 | 0.9218 | -0.0348 | -0.0248 | -0.0019 |

Pomak uvlači oba ruba za dvije sekunde. D grafa koristi vlastitu vremensku potporu. Razlika graf − FIT uspoređuje izvore na zajedničkoj potpori. Svih pet osnovnih i pet pomaknutih usporedbi zadovoljilo je unaprijed zapisane kriterije.

Aktivnost s vremenskim neslaganjem i poznatim razmakom od 802 s vratila je graph_extent_mismatch i null. U planiranom primjeru case-03 nije pronađena točka s nedostajućim pulsom. Praznine senzora unutar i izvan odabira provjerene su sintetički. Osam rezultata za cijelu aktivnost odgovara spremljenom izlazu faze 5, uključujući polovice i razloge nedostupnosti.

U lokalnoj reprodukciji s istim osam snimaka medijan obrade detalja bio je 29.56 ms prije i 30.38 ms poslije (40 mjerenja po verziji). Novi račun odabira trajao je 9.18 ms u medijanu i 14.48 ms najdulje (60 mjerenja).

Na produkciji su u Chromiumu izmjerene pojedinačne primjene (klik do potvrde prikazanog rezultata).
- tailscale, 390 px · dostupan 86 ms, nedostupan 81 ms.
- loopback, 1440 px · dostupan 87 ms, nedostupan 82 ms.

Prošlo je 237 backend testova i po 42 testa u Chromiumu i Firefoxu. Provjerene su širine 320, 360 i 390 CSS px te desktop. Fizički Android, stvarna mobilna tipkovnica i nastavak nakon odlaska u pozadinu na telefonu ostaju neprovjereni. Lokalna produkcija i Tailscale s računala poslužili su svih 62 očekivanih datoteka. Produkcijske provjere glavnih modula završile su bez zabilježenih HTTP pogrešaka i grešaka konzole.

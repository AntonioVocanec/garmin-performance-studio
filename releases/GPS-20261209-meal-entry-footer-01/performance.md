# Dodaj obrok

Produkcijsko izdanje `GPS-20261209-meal-entry-footer-01`, izvorni commit `ffd4f44e802e7033ab88326328a0e358383c6e9f`. U stavkama obroka radnje skeniranja i unosa preko AI-ja otvaraju se iz izbornika ⋮. U podnožju ručnog unosa nalaze se primarna potvrda i sekundarno spremanje za nastavak. Oba gumba koriste postojeći obrazac i postojeći postupak spremanja. Zatvaranje i Escape koriste postojeću zaštitu dok je spremanje u tijeku. Zatvaranje običnog nespremljenog unosa odbacuje unos.

| Širina × visina (CSS px) | Vidljivi popis recepata prije → poslije (px) | Visina podnožja prije → poslije (px) |
|---|---:|---:|
| 320 × 568 | 159 → 179 | 113 → 94 |
| 360 × 740 | 208 → 401 | 113 → 44 |
| 390 × 844 | 208 → 477 | 113 → 44 |
| 1440 × 900 | 208 → 480 | 106 → 45 |
| 390 × 405 | 0 → 66 | 113 → 44 |

Mjerenje u Chromiumu s 35 sintetičkih recepata i osam otvaranja po veličini prozora. Medijan vremena između aktiviranja gumba i vidljive tražilice iznosio je 32.2 ms prije i 32.0 ms poslije. Broj API zahtjeva tijekom istog slijeda iznosio je 163 prije i 163 poslije. Mjerenje uključuje trošak automatizacije.

Prošla su 204 backend testa i 48 pregledničkih provjera u svakom od dva preglednika. Ponašanje uz tipkovnicu provjereno je fokusiranjem unosa, smanjivanjem visine vidljivog prostora i simuliranim pomakom visualViewporta. Fizički Android nije bio dostupan.

Na produkciji su provjerena četiri glavna modula uz mobilni i desktop prikaz u Chromiumu i Firefoxu. Provjerene su akcije izbornika, galerija, odsutnost dupliciranih gumba i dostupnost podnožja. Fizička kamera, mikrofon i vanjski AI servis nisu korišteni za produkcijski smoke test.

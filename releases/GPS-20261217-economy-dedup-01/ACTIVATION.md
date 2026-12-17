# GPS-20261217-economy-dedup-01

Aktivirano 2026-12-17T14:45:33+01:00 na osnovi GPS-20261217-overview-plan-link-01 (cdd54a611b7f469498767ae8e25094b3cf79a607). Implementacija 771121a6804aeca58d5d427ccae562cac304664a.

U Trendovima su uklonjeni drugi prikaz Running Economyja, opis i dodatno montiranje. Race Predictor koristi punu širinu. Samostalni alat, zajednički profil i zasebni offline izvoz ostaju očuvani. Provjereno svih osam datoteka predaje prema odobrenom patchu.

## Provjere

Python 4/4, Node 7/7, Svelte bez pogrešaka i upozorenja. Playwright 72/72 prije objave. Nakon zamjene ulaznog HTML-a provjereno je 192 resursa po adresi, zdravlje, ugovor API-ja i integritet baze. Poslužitelj je ostao aktivan. Prethodni resursi sačuvani su za otvorene stranice.

Na objavljenom sučelju prošlo je 36/36 provjera u Chromiumu, Firefoxu i WebKitu sa simuliranim API-jem. Provjereno svih 15 odredišta na 390 i 1366 px, Running Economy i Trendovi na 320 do 1920 px. Service worker bio je blokiran. Izvorni tim prijavio je pad provjere Runna kalendara u WebKitu s uključenim service workerom i na prethodnoj osnovi. Fizički uređaji nisu testirani.

## Povrat

Uz zasebno odobrenje provjeriti aktivno izdanje i SHA-256 skripte u manifestu. Ako je ovo izdanje još aktivno, pokrenuti backups/GPS-20261217-economy-dedup-01/restore-index.py iz glavne kopije i ponovno provjeriti oba ulaza prema prethodnom manifestu. Git povrat voditi zasebnim revertom uz očuvanje novijih izmjena. Nema migracije.

# Tempo i puls tijekom treninga

Metoda `whole-session-speed-hr-v1` vrijedi za detalje trčanja, uključujući traku. Poslužitelj prima sažetak i izvorni graf iz postojećeg dohvata aktivnosti. Novi odjeljak prikazuje njihov zajednički rezultat. Učitavanje Pregleda, osobne reference i referentna razdoblja 7/28 imaju vlastiti životni ciklus.

## Vremenska os i kriteriji

U Garmin Connect activity-service odgovoru koristimo isključivo `summaryDTO.startTimeGMT`, `elapsedDuration` i `duration`. U prethodnoj provjeri u osam odgovora te vrste zadnja su dva polja odgovarala FIT session elapsed i timer trajanju. Moving duration ima drugo značenje. Ova veza vrijedi za provjereni izvor. UTC početak određuje nulu potpuno neovisno o prvoj točki. Prihvaća se deklarirano proteklo vrijeme u sekundama ili milisekundama. Oba izvora moraju pripadati istoj aktivnosti. Dostupne lokalne vrijednosti datuma, trajanja i udaljenosti služe provjeri kompatibilnosti. Podudarnost ne otkriva svaku moguću naknadnu ispravku. Kombinaciju zastarjelog i novijeg izvora treba ponovno uskladiti.

Ukupno vrijeme i timer mogu se razlikovati do dvije sekunde. Veća pozitivna razlika zahtijeva vremenske granice pauze. Graf mora dosezati oba kraja unutar jedne tipične udaljenosti među točkama, ograničene na 2–10 s kao u fazi 4. Polovice su [0,T/2] i [T/2,T] gdje je T elapsed. Potpora počinje i završava na izmjerenim točkama. Duplikat isključuje susjedne intervale. Oba kraja svakog intervala moraju sadržavati brzinu ≥0 i puls >0 s potvrđenim jedinicama. Interval smije trajati najviše min(10 s, 3 × medijan razmaka). Integracija je trapezna i ograničena vremenskim granicama polovice.

Prag za ovu verziju iznosi **120 s ukupno i šest različitih uparenih izmjerenih vremenskih oznaka koje sudjeluju u potpori po polovici**. Tako se uspoređuje barem minuta po polovici i jedna kratka skupina točaka ne može predstavljati cijeli trening. Svaka polovica mora imati najmanje 90 % vremenske potpore, a nepodržani raspon smije trajati do 30 s. To su pravila proizvoda i numeričke upotrebljivosti. Stabilnost pulsa i uspon nisu kriteriji. Valjana brzina nula doprinosi trajanju i integralu.

## Rezultat

`detail.sessionPacePulse` sadrži identitet aktivnosti, metodu, `whole_session`, `descriptive_only`, status oba izvora, vremensku osnovu, UTC početak, timer i elapsed vrijeme, prvu i zadnju točku, dijagnostiku uzoraka, status izračuna i niz razloga. Svaka određena polovica sadrži početak i kraj u sekundama od početka aktivnosti, nazivnik trajanja, zajedničko podržano vrijeme, udio potpore, najdulju prazninu, broj uparenih vremenskih oznaka, vremenski ponderiran puls u bpm i brzinu u m/s. Ako ne možemo odrediti aktivne polovice, njihov popis ostaje prazan.

Tempo u s/km je 1000 / prosječna brzina. E u m po otkucaju je 60 × prosječna brzina / prosječni puls. D u postocima je 100 × (1 − E2/E1). Pozitivan D znači manji odnos u drugoj polovici. Negativan D znači veći odnos. Izostanak valjane usporedbe daje null. Račun koristi punu preciznost. Postotak zaokružen na nulu prikazuje se bez smjera. Ako je prosječna brzina druge polovice nula uz valjanu potporu, tempo te polovice nema konačnu vrijednost, a D može biti 100 %. Izostanak snage ne utječe na usporedbu.

Cijela aktivnost može sadržavati zagrijavanje, promjene brzine, intervale, oporavak, rastrčavanje i mirovanje. Izračun ne određuje svrhu aktivnosti, kondiciju, oporavak ili preporuku za idući trening.

# Ručno odabrani raspon · selected-range-speed-hr-v1

Odabir je na osi proteklog vremena od potvrđenog početka sesije. Obje polovice dijele se na aritmetičkoj sredini odabira. Vremenska potpora, prag razmaka i integracija isti su kao za cijelu aktivnost. Račun koristi puni graf. Interpolacija je dopuštena samo unutar već podržanog intervala; interpolirani rub ne povećava broj mjerenja.

## Politika prije evaluacije

Donja granica je 120 sekundi, najmanje 6 različitih uparenih izmjerenih točaka po polovici, 90 % vremenske potpore i najdulja praznina do 30 s. Minuta po polovici i šest opažanja služe prikazu opisnog prosjeka. Za osjetljivost dodatno izračunavamo D nakon uvlačenja oba ruba za 2 s, uz novu sredinu i iste uvjete potpore. Promjena veća od 1 postotnog boda daje napomenu o osjetljivosti, uz izvorni rezultat i bez pomicanja korisničkih granica. Nedostatak potpore za probu ostavlja osjetljivost nepoznatom. Stabilnost pulsa nije kriterij.

Za provjeru izvora uspoređujemo isti raspon i zajedničku vremensku potporu. Inženjerske granice su 1 bpm za srednji puls, 0,05 m/s za srednju brzinu i 1 postotni bod za razliku D. Posebno izvještavamo promjenu grafovog D te promjenu razlike graf–FIT nakon uvlačenja granica. Te provjere nemaju fiziološko značenje.

Unaprijed odabrani primjeri iz lokalnog uzorka: case-01 900–2700 s, case-03 600–2400 s, case-06 301–1201 s na traci, case-01 91–211 s kao kratak odabir, case-01 od početka prvog izvedenog kruga s promjenom evidentiranog intenziteta minus 60 s do iste granice plus 120 s, case-03 raspon od 180 s uz prvi zapis s nedostajućim pulsom (prilagodba samo rubu sesije), case-02 120–420 s kao kontrola nespojive vremenske osi. Ako nema označene promjene intenziteta ili senzorske praznine, primjer se označava nedostupnim. Granice među točkama dodatno provjeravamo sintetički.

## Snimka i dostupnost

Odgovor detalja veže aktivnost, revizije sažetka i grafa, stanje izvora te verzije obje metode u identifikator snimke. Upit raspona čita te izvore iz postojeće predmemorije. HTTP 409 traži ponovno učitavanje detalja kad se snimka izmijenila ili istekla. Aktivnost i zadnji potvrđeni odabir ostaju povezani u trenutnoj sesiji. Kontrola podržava cijele sekunde i do tri decimalna mjesta za granice. Vraćene granice i izračun zadržavaju izvornu preciznost.

Nespojive revizije, nepoznate jedinice ili vremenska os, neusklađeni krajevi grafa i nepoznate granice potrebne pauze vrijede za svaki odabir. Potpora senzora i uparenih mjerenja računa se u svakoj polovici odabira. Za graf i račun vrijedi isti početak. Kod nepouzdane osi korisniku ostaje objašnjenje. Dijagnostička proba rubova za 2 s dopušta i 116 s pri odabiru od 120 s ako su uvjeti potpore zadovoljeni. Iz nje se ne može primijeniti kraći korisnički raspon.

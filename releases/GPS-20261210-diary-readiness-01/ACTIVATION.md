# GPS-20261210-diary-readiness-01

## Dnevnik prehrane

Kad su dostupni lokalni dnevnik i profil odabranog datuma, može se odmah otvoriti unos obroka. Garminova se energija paralelno učitava u svojem području. Izvorni build čeka završetak tog zahtjeva do 1.200 ms. Zadržavanjem odgovora u QA-u potvrđeno je da je novi build ranije uporabiv, da se dohvaćeni trening naknadno prikaže i da tekst pretrage u otvorenom obroku ostane sačuvan. Predmemorija, nastavci dohvata, provjera datuma i postojeći postupci spremanja koriste isti put.

## Mjerenje

Izolirani Chromium i novi kontekst za svaki prolaz, osam mjerenja po buildu i uvjetu. U redoslijedu A–B–B–A uspoređeni su izdanje GPS-20261210-lab-entry-01 i završni kandidat. Početak je navigacija izravno u dnevnik, kraj objava nutrition:initial-ready nakon lokalnih odgovora. Isti sintetički odgovor Garminove energije bio je odgođen 2.400 ms. Svaki je prolaz imao tri lokalna API zahtjeva, za dnevnik, profil i energiju.

| Profil | Prethodni medijan | Novi medijan |
| --- | ---: | ---: |
| Desktop 1366 × 768 | 1.340 ms | 160 ms |
| Mobilni prikaz 390 × 844 | 1.340 ms | 154 ms |
| Mobilni prikaz, 4× sporiji CPU | 1.875 ms | 762 ms |

Hladno otvaranje sa sporim izvorom mjeri ubrzanje dnevnika. Vrijeme do dolaska same energije uključuje trajanje simuliranog izvora i raspored preglednika, pa se iz njega ne izvodi tvrdnja o Garminovoj produkcijskoj latenciji.

## Kumulativna provjera poliranja

U trenutku identifikacije čekanja na energiju, u odvojenoj naizmjeničnoj seriji s osam ponavljanja po profilu uspoređeni su GPS-20261210-diary-stock-01 i GPS-20261210-lab-entry-01. Korišteni su verificirani statički resursi tih izdanja, ista QA aplikacijska pozadina i zasebne svježe baze. Dnevnik je do prvog uporabivog prikaza prenio medijan 142.664 B umjesto 153.828 B. Od prvog odabira Laboratorija do vidljivog prikaza sna mobilni medijan bio je 206 ms umjesto 243 ms, a uz 4× sporiji CPU 581 ms umjesto 726 ms. U tom je prijelazu jedan lokalni zahtjev manje po prolazu. Na desktopu je laboratorijski medijan bio 244 ms prema prethodnih 240 ms. Povratak među već otvorenim modulima koristio je uglavnom spremne snimke bez novog glavnog čitanja. Vremena su opisni lokalni rezultati, ne produkcijski percentili.

Ranija izdanja zadržavaju zasebne dokaze za početni Pregled, rad grafikona, smanjeno učitavanje alata Prehrane, čitljivije poruke izvora i popravak prebacivanja modula pri nedovršenoj sinkronizaciji.

## Povrat

Prethodno aktivno izdanje GPS-20261210-lab-entry-01 spremljeno je u backups/GPS-20261210-diary-readiness-01 zajedno s provjerenom kopijom baze, izvorom i manifestom. Za povrat provjeriti kontrolne zbrojeve prethodnih resursa, atomski vratiti prethodnu ulaznu stranicu te zadržati hashirane datoteke obaju izdanja i aktivnu korisničku bazu. Nakon toga provjeriti lokalni i Tailscale pristup te evidentirati povrat u Gitu.


## Verifikacija

- Izvorni commit 82418462ad73f0c524387c86672c2e27e0811688. Produkcijski build uspješan. Typecheck 0 pogrešaka i upozorenja. 278 backend testova, puni Chromium paket od 290 scenarija i 29 ciljanih Firefox scenarija.
- Pregledana su sva četiri modula na 390 i 1366 CSS px. Dnevnik je zasebno provjeren na 320, 390 i 1366 CSS px prije i nakon odgovora Garminove energije. Puni paket uključuje sedam veličina navigacije, tipkovnicu, povrat skrola, recepte, galeriju, obroke i provjere promjene datuma. U isporučenim korisničkim izvorima pretraga atribucije o načinu razvoja nije pronašla takav tekst.
- Lokalna i Tailscale provjera po 104 resursa. Na obje adrese potvrđeni su dnevnik prije odgovora Garminove energije, očuvanje aktivne pretrage, postavka zaliha i četiri modula. Tijekom provjere jedno početno čitanje energije po adresi, bez API upisa i HTTP pogrešaka. Prethodno otvoreni tab zadržao je nespremljeni tekst i učitao odgođenu usporedbu.
- SQLite provjera integriteta i provjera stranih ključeva prolaze. U odnosu na kopiju očuvani su zapisi i ključevi. Jedna uspješna redovna korisnička promjena statusa dovršenosti dnevnika potvrđena je u pristupnom logu. Nije bilo dodatnih promjena u nutritivnim tablicama. Fizički uređaji ostaju OPEN.

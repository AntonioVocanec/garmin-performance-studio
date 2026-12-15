# GPS-20261215-run-priorities-01

## Analiza trčanja

Sažetak ističe odstupanja u odnosu na uobičajene vrijednosti i razlikuje ih od dokaza o uzroku. San, varijabilnost pulsa i puls u mirovanju imaju osobne raspone. Opterećenje, uspon, čeoni vjetar i ugljikohidrati koriste slične ranije treninge. Neuobičajeno dugo ili kratko trajanje sna traži provjeru zapisa. U oporavku nakon intervala smjer promjene pulsa piše riječima.

Uz nedostatan zapis prehrane prikazani su razlog i poveznica za odabrani datum. Moja izvedba upozorava na nedovršene dnevnike prije planiranog trčanja. Lokalni izračun ponovno koristi već pročitana mjerenja unutar pojedinog zahtjeva. Kasniji odgovor s uvjetima ili intervalima pokreće novi dohvat pri promjeni mjerenja.

Povijest ocjena prema zadanim postavkama ostaje u pregledniku. Sinkronizacija je dobrovoljna za svaki uređaj. Nakon uključivanja korisnik može prenijeti ocjene koje nedostaju na istom poslužitelju. Istodobne promjene zaštićene su provjerom verzije. Ocjene ne mijenjaju analizu.

## Provjera i aktivacija

Prag razumljivosti bio je osam od deset glasova. Svih deset simuliranih korisnika prihvatilo je oba izdanja u provjeri. Nakon prvog kruga pojašnjen je smjer promjene pulsa za vrijeme odmora i u usporedbama unosa. U završnom krugu pregledane su datoteke s jednakim kontrolnim zbrojevima kao u aktiviranom paketu. Simulacije nisu istraživanje sa stvarnim ispitanicima.

Izvorni commit `faf486044304d74ba90386010a50c1a95fd9f4e7`. Prošlo je 696 Python testova, provjera Sveltea i izgradnja. Prošlo je svih 300 ciljanih provjera u tri preglednika te svih 39 provjera zahvaćene datoteke nakon zadnje dorade. Prošlo je 18 produkcijskih scenarija čitanja, od toga 3 pri ponavljanju. Ponovljeni scenariji obuhvatili su ciljeve intervala, opterećenje prije starta i usporedbe ranijeg rada. Pri zasebnoj dodatnoj provjeri obnova plana privremeno nije vratila spreman rezultat. U zajedničkom ponavljanju sva tri scenarija prošla su bez promjena koda. Prvi dohvat detalja i dalje može kasniti. Pisanje sinkroniziranih ocjena provjereno je u izdvojenom okruženju. Fizički uređaji i cjelokupan Playwright paket nisu provjereni.

Uz aktivaciju je ponovno pokrenut lokalni poslužitelj. Provjereni su lokalni i Tailscale pristup te stare i nove datoteke. Shema baze je nepromijenjena, provjere integriteta i vanjskih ključeva su uredne.

## Povrat

Nakon provjere aktivne verzije i lokalnih promjena pokreni `py -3.14 backups/GPS-20261215-run-priorities-01/deliver.py rollback` iz korijena projekta. Skripta vraća prethodnu ulaznu stranicu i izmijenjene module poslužitelja, ponovno pokreće poslužitelj i provjerava datoteke. Povrat izvora u Gitu zahtijeva zaseban pregled i commit.

# GPS-20261213-run-checkpoints-02

Aktivirano 2026-12-13T12:37:33.564891+01:00. Izvor `2f3d4acb22d17e6464ca3ad15c2c19f69cdf3834`. Prethodno izdanje `GPS-20261213-usda-search-01`.

## Analiza trčanja

Zasebna obnova plana i pulsa zadržava preostala mjerenja. Puls na 30 i 60 s uspoređuje se i prema položaju prijelaza u seriji. Na zahtjev se procjenjuju uspon i čeoni vjetar po ponavljanju. Povijest preskače dohvat pulsa za različite rasporede. Obnova postavki prikazuje ishod po spremištu i ponavlja neuspjele korake. Pravila vrijede prema RUN_CONDITIONS.md.

## Provjera i povrat

Prošli su Vite build, Svelte provjera bez pogrešaka i upozorenja, 565 Python testova i ciljane provjere u Chromiumu (69), Firefoxu (40) i WebKitu (40). Dvije provjere odabira dionice u WebKitu prošle su pri zasebnom ponavljanju. Nakon spajanja izmjene USDA ponovljeni su Python, Svelte, izgradnja, ciljani Chromium i osam ključnih provjera u WebKitu i Firefoxu. Zasebni širi skup s povijesnim provjerama ukinutih prikaza Pregleda nije prošao i nije uključen u ove brojke. U produkciji je prošlo osam provjera stvarnih treninga bez korisničkih upisa na poslužitelju. Prva automatska usporedba nakon povratka na trening jednom nije krenula kad plan i puls nisu bili dostupni. Nakon povratka izvora svih osam provjera prošlo je bez izmjena aplikacije. U izdvojenoj provjeri naknadni dohvat plana pokrenuo je spremljenu usporedbu. Širine od 320 do 1.366 px provjerene su u pregledniku. Fizički uređaji nisu testirani.

Nakon ponovnog pokretanja poslužitelja provjereno je svih 164 datoteka na svakoj od dviju postojećih adresa te 137 API putanja. Provjere baze i stranih ključeva prošle su prije i nakon aktivacije bez promjene sheme.

Nakon provjere aktivnog izdanja i lokalnih promjena pokreni `py -3.14 backups/GPS-20261213-run-checkpoints-02/deliver.py rollback` iz korijena projekta. Skripta vraća prethodnu ulaznu stranicu i tri izmijenjena modula, ponovno pokreće poslužitelj i provjerava prethodne datoteke. Povrat izvora u Gitu zahtijeva zaseban pregled i commit.

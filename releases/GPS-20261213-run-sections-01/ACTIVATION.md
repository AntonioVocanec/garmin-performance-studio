# GPS-20261213-run-sections-01

**Analiza trčanja** aktivirana je 13. prosinca 2026. iz commita `9e5c53b`. Prethodno izdanje bilo je `GPS-20261213-catalog-refill-01`.

## Tri dorade

1. Usporedba dionica izjednačava udaljenost i početak od starta, uključujući izbor nakon prvog kilometra i vlastiti raspon. Trasa i profil zasebni su filtri. Uvjeti dohvaćanja i pragovi opisani su u `RUN_CONDITIONS.md`.
2. Sažetak objašnjava usporedbu izvedbe, dostupnost potpunih dnevnika i učinak filtara. Rezultat nepotpunog dohvata je privremen. Usporedba cijelih treninga razlikuje vjetar na dvjema polovicama.
3. Spremljena pitanja provjeravaju se pri otvaranju analize ili osvježavanju i prikazuju provjerljive parove i razloge isključenja. Praćenje radi na cijelim treninzima. Sinkronizacija s privatnom datotekom uz arhivu uključuje se na zahtjev.

## Provjera

Prošlo je svih 445 Python testova, 57 ciljanih scenarija u Chromiumu i po 33 u Firefoxu i WebKitu. Svelte i TypeScript prošli su bez pogrešaka i upozorenja. Vite i dalje upozorava na veličinu paketa ECharts.

Na aktivnoj aplikaciji prošlo je sedam provjera u Chromiumu. Testovi su uključili trčanja iz arhive, stvarne dionice, filtre i poveznice na dnevnik te automatsku provjeru pitanja u zasebnom profilu preglednika. Provjerene su širine 320, 390, 768, 862 i 1366 px. Zahtjevi za pisanje iz preglednika bili su blokirani. Spremanje na poslužitelju i sukob verzija testirani su na izdvojenim podacima. Fizički uređaji nisu testirani.

Na lokalnoj i Tailscale adresi provjereno je po 161 datoteka i po 40 dodatnih resursa prethodne verzije. Svih 127 postojećih API putanja je očuvano. Dodane su tri putanje za dionice, postavke i provjere kasnijih trčanja. Poslužitelj je ponovno pokrenut. Shema baze je nepromijenjena, a provjere integriteta i stranih ključeva prošle su prije i nakon aktivacije.

## Povrat na prethodno izdanje

Provjeri da je ovo izdanje aktivno i pregledaj lokalne izmjene. Iz korijena projekta pokreni `py -3.14 backups/GPS-20261213-run-sections-01/deliver.py rollback`. Skripta vraća prethodnu ulaznu stranicu i prethodne verzije šest izmijenjenih modula poslužitelja te ponovo pokreće aplikaciju. Tri dodana modula ostaju izvan aktivnih ruta. Zasebna privatna datoteka postavki ostaje na disku. Povrat izvora u Gitu zahtijeva zaseban pregled i commit.

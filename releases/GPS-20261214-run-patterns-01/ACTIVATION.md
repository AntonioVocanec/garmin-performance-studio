# GPS-20261214-run-patterns-01

## Analiza trčanja

- Plan i korisničke potvrde imaju prednost. Izvedena namjena iz naziva posebno je označena i izostavljena iz stroge usporedbe u sažetku.
- Ponavljanja se mogu usporediti po zadatku, dotadašnjem radu i oporavku bez oslanjanja na redni broj ili puls za odabir para.
- Na duljim trčanjima alat traži uzastopna odstupanja unutar istog dijela. Graf po kilometru prikazuje zasebnu usporedbu s ranijim trčanjima.
- Osobna usporedba UH izdvaja nepreklapajuće parove za prethodni dan i prethodna dva dana. Provjera vremena je izborna. Zaključak razdvaja izmjerene promjene, moguće čimbenike i ograničenja podataka.

## Provjera i aktivacija

Prošli su izgradnja, `pnpm check`, 630 Python testova, 89 ciljanih provjera u Chromiumu i po 48 u Firefoxu i WebKitu. Vite upozorava na veličinu paketa, a Starlette na zastarjelu testnu ovisnost. Cijeli skup Playwright testova i fizički telefoni ostaju izvan ove provjere.

Na produkciji je prošlo 13 scenarija čitanja. Očekivanja ranijih provjera prilagođena su nakon zasebne provjere proširenog uzorka i izračuna na dionicama. Na obje postojeće adrese provjereno je po 164 aktivnih datoteka, 40 prethodnih resursa i 139 API putanja. Poslužitelj je ponovno pokrenut, a ulazna stranica zamijenjena atomarno. Provjere integriteta i stranih ključeva prošle su prije i nakon aktivacije bez promjene sheme.

## Povrat

Nakon provjere zadnjeg aktivnog izdanja i lokalnih promjena pokreni `py -3.14 backups/GPS-20261214-run-patterns-01/deliver.py rollback` iz korijena projekta. Skripta vraća prethodnu ulaznu stranicu i prethodne verzije izmijenjenih modula te ponovno pokreće poslužitelj. Novi modul ostaje izvan uporabe. Povrat izvora u Gitu zahtijeva zaseban pregled i commit.

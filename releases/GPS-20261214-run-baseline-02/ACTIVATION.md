# GPS-20261214-run-baseline-02

## Analiza trčanja

- Graf po kilometru prikazuje središnji raspon ranijih mjerenja pri sličnom tempu ili pulsu. Povijesna provjera uspoređuje svako ranije mjerenje samo sa starijim datumima iz dostupne skupine.
- Osjetljivost rezultata provjerava se izostavljanjem pojedinih datuma, izdvajanjem potvrđenih podataka i usporedbom dostupnih razdoblja.
- Izravni parovi intervala, slične faze različitih serija i promjene unutar serije prikazuju se odvojeno.
- Usporedba prehrane koristi jedan ili dva prethodna dana, namjenu, duljinu i dostupne podatke o strukturi dužina. Popis nepotpunih dnevnika vodi na pojedine datume.
- Pitanja u zaključku povezuju mjerenja s podacima o oporavku, uvjetima i prehrani. Otvaranje grafikona ostaje na zahtjev.

## Provjera i aktivacija

Prošli su izgradnja, `pnpm check`, 646 Python testova, 91 ciljana provjera u Chromiumu i po 50 u Firefoxu i WebKitu. Jedan WebKit scenarij odabira ponavljanja zakazao je u paralelnom radu. Ponovljen je zasebno i u serijskom prolazu. Za zapis sata bez povijesti dodana je obrada praznog popisa. Vite upozorava na veličinu paketa, a Starlette na zastarjelu testnu ovisnost. Cijeli skup Playwright testova i fizički telefoni ostaju izvan ove provjere.

Na produkciji je prošlo svih 14 scenarija čitanja. Dva su ponovljena nakon privremenog ograničenja dohvata Garminovih podataka. Na obje postojeće adrese provjereno je po 164 aktivnih datoteka, 40 prethodnih resursa i 139 API putanja. Poslužitelj je ponovno pokrenut, a ulazna stranica zamijenjena atomarno. Provjere integriteta i stranih ključeva prošle su prije i nakon aktivacije bez promjene sheme.

## Povrat

Nakon provjere zadnjeg aktivnog izdanja i lokalnih promjena pokreni `py -3.14 backups/GPS-20261214-run-baseline-02/deliver.py rollback` iz korijena projekta. Skripta vraća prethodnu ulaznu stranicu i prethodne verzije izmijenjenih modula te ponovno pokreće poslužitelj. Novi modul ostaje izvan uporabe. Povrat izvora u Gitu zahtijeva zaseban pregled i commit.

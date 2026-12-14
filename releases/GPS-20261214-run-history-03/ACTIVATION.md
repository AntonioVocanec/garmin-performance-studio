# GPS-20261214-run-history-03

## Moja izvedba i Analiza trčanja

- Verzija 1 lokalne arhive čuva izvedena mjerenja cijelih kilometara, pokrivenost, strukturu, ponavljanja i oporavak uz bazu. U novoj arhivi nema koordinata ni sirovih Garminovih odgovora. Detalji se popunjavaju pri obradi treninga ili na zahtjev za pojedino trčanje.
- Moja izvedba uspoređuje dva jednaka razdoblja od 28, 56, 90, 180 ili 365 dana. Promjena medijana zahtijeva barem tri različita datuma u oba razdoblja. Pogreška procjene koristi samo starije datume. Različite intervalne protokole prikaz razdvaja.
- Priprema prikazuje sljedeće prepoznato trčanje iz lokalnog kalendara, prethodna dva dana prehrane, usporedive dane i pokriće opterećenja. Satni prozori završavaju posljednjom dostupnom sinkronizacijom za odabrani datum.
- Upis hrane i pića uz trening čuva se odvojeno od dnevnika. Revizija zapisa štiti od prepisivanja promjena iz drugog prozora. Pri sigurnosnom kopiranju treba uključiti i mapu s nastavkom `-run-data` uz bazu.
- Tijek trčanja uspoređuje tempo i puls unutar istog dijela te dostupne podatke o usponu, vjetru i dinamici. Zaključak prikazuje dostupne promjene i zabilježeni unos bez zaključivanja o uzroku.

## Provjera i aktivacija

- Izvorni commit `8a6aff372dda7538253781707680ea73c7c93acb`. Aktivacija uključuje ponovno pokretanje poslužitelja, provjeru oba pristupa, zadržavanje prethodnih resursa i provjeru integriteta baze bez promjene sheme.
- Python je prošao 660 testova. Svelte provjera prošla je bez pogrešaka i upozorenja. Produkcijski build prošao je provjeru SHA-256 sažetaka datoteka prema testiranom buildu.
- Ciljani Playwright testovi prošli su u Chromiumu (98), Firefoxu (51) i WebKitu (51). Jedna provjera vidljivosti gumba za ponovni pokušaj u WebKitu pala je u skupnom izvođenju i prošla u sva tri zasebna ponavljanja. Produkcijske provjere obuhvatile su 15 scenarija s pristupom samo putem GET zahtjeva. Ukupno 13 provjera prošlo je u skupnom izvođenju, a provjere intervalnog cilja i prijelaza na posljednji trening prošle su pri zasebnom ponavljanju. Pisanje unosa testirano je izdvojeno. Puni Playwright paket i fizički telefoni nisu testirani.

## Povrat

Nakon provjere zadnjeg aktivnog izdanja i lokalnih promjena pokreni `py -3.14 backups/GPS-20261214-run-history-03/deliver.py rollback` iz korijena projekta. Skripta vraća prethodnu ulaznu stranicu i prethodne verzije izmijenjenih modula te ponovno pokreće poslužitelj. Novi moduli ostaju izvan uporabe. Lokalni zapisi ostaju sačuvani. Povrat izvora u Gitu zahtijeva zaseban pregled i commit.

# GPS-20261215-run-clarity-01

## Analiza trčanja i Moja izvedba

- Pregled i donja navigacija otvaraju odabrano trčanje. Analiza omogućuje promjenu trčanja ili datuma i povratak na danas. Izvorne upute vezane su uz datum plana.
- Zaključak prikazuje puni raspon sporijih ponavljanja i uvjete za procjenu unosa ugljikohidrata. U oporavku razlikuje prekid, granicu odmora i manjak uzoraka. Usporedba završnice koristi završni neprekinuti zadatak.
- Provjera unatrag koristi ranije datume i izdvaja namjene. Stvarne spremljene procjene poštuju potvrđene i opozvane veze, pomaknute treninge i nevaljana mjerenja. Jedan trening ne može automatski pokriti još jedan plan.
- Zasebna postavka omogućuje popunjavanje vjetra za 90 dana. Početno je isključena. Prije aktiviranja prikazuje se što se dijeli s Open-Meteom. Arhiva pohranjuje procjene po kilometru. Usporedba jačine uzdužnog vjetra uzima apsolutne vrijednosti.
- Odgovor o uspješnom spremanju unosa ažurira prikaz i reviziju čak i ako naknadna obnova usporedbe zakaže.

## Provjera i aktivacija

Izvorni commit `c1b59140994a7d201097adea2a21e0500b045caf`. Aktivacija je zadržala prethodno izdanje Prehrane. Provjereni su lokalni i Tailscale pristup te stare i nove datoteke. Shema baze je nepromijenjena, integritet i vanjski ključevi su uredni.

Prošlo je 687 Python testova, provjera Sveltea i izgradnja. Za Analizu, Moju izvedbu i Pregled prošlo je 279 ciljanih scenarija u Chromiumu, Firefoxu i WebKitu. Nakon spajanja ponovno su prošla 42 ciljana scenarija trčanja na izdvojenim bazama. Produkcijske provjere čitanja prošle su za 17 scenarija, od toga 2 pri ponavljanju. Fizički uređaji i cjelokupan Playwright paket nisu provjereni.

U dodatnoj provjeri Prehrane izvorni WebKit test osvježavanja preostalog broja doza nije prošao ni na prethodnom ni na ovom izdanju. Oba scenarija prošla su uz fokus i pomicanje do prekidača prije klika. To ostaje zasebna provjera interakcije u dnevniku.

## Povrat

Nakon provjere aktivne verzije i lokalnih promjena pauziraj popunjavanje i pokreni `py -3.14 backups/GPS-20261215-run-clarity-01/deliver.py rollback` iz korijena projekta. Skripta vraća prethodnu ulaznu stranicu i prethodne verzije izmijenjenih modula te ponovno pokreće poslužitelj. Lokalni zapisi ostaju sačuvani. Povrat izvora u Gitu zahtijeva zaseban pregled i commit.

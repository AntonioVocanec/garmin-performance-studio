# Poliranje prikaza i učitavanja Prehrane

Izdanje `GPS-20261210-ui-polish-01` koristi aplikacijski commit `7175c43fafe8224b7b3b2f76903019110b92fb39`, nastao iz verificiranog izdanja `GPS-20261210-diary-stock-01`.

Šest komponenata za recepte, sastojke i potrošnju zaliha učitava se kad ih korisnik otvori. Početni JavaScript paketa NutritionShell ima 213.135 umjesto 240.014 bajtova. CSS istog paketa ima 24.599 umjesto 30.764 bajta. Zbroj tih dviju datoteka smanjen je za 33.044 bajta prije kompresije, odnosno za 9.373 bajta uz gzip. To je mjera veličine paketa. Ukupni prijenos ovisi o korištenom odjeljku i predmemoriji.

U okviru aplikacije obavijest o prekidu mreže sada je u pomičnom sadržaju. Četiri glavne stavke ostaju na dnu i pri gubitku veze. Uklonjen je podnaslov uz naziv aplikacije te skraćen tekst u podnožju uz zadržane informacije o izvoru i lokalnom dnevniku.

## Provjera

- Oba regresijska testa reproducirala su propuste na prethodnom buildu. Završni build prošao je 283 Chromium testa, 278 backend testova i 33 ciljana Firefox testa. U Firefoxu su preskočena tri testa ovisna o Chromiumu. Typecheck je završio bez pogrešaka i upozorenja. Pregledane su snimke sva četiri modula na 390 i 1366 CSS px.
- Na produkciji su lokalno i preko Tailscalea prošla sva četiri modula, prekid i povrat mreže, odgođeno učitavanje alata, dnevni unos, recepti, prijašnji obroci i prisutnost postavke za manjak zaliha. Provjerena su 104 resursa po adresi. Pregled nije izvršio API upise i nije zabilježio HTTP pogreške ni iznimke stranice. Prethodno otvoreni tab zadržao je tekst pretrage i učitao odgođeni modul.
- SQLite provjera integriteta i provjera stranih ključeva prošle su. Potvrđena je podudarnost 30 nutritivnih tablica i očuvanje ranijih ključeva u deset drugih tablica. Fizički telefon ostaje otvoren za provjeru.
- Prvo mjerenje na prethodnom buildu označilo je prijelaz u Laboratorij uz 4× sporiji CPU kao daljnji prioritet. Trag uključuje obradu EChartsa i značajan trošak rasporeda. Usporedno mjerenje ponavlja se odvojeno od punog regresijskog paketa.

## Povrat

Kopija baze, prethodni izvor, prethodni frontend i manifest nalaze se u `backups/GPS-20261210-ui-polish-01`. Za povrat potvrditi kontrolne zbrojeve prema prethodnom manifestu i atomski vratiti prethodni `index.html`. Zadržati aktivnu korisničku bazu i hashirane datoteke obaju izdanja. Nakon povrata provjeriti obje adrese.

## Usporedno mjerenje

`module-navigation.spec.ts` ponovljen je osam puta po buildu i po profilu, uz iste sintetičke odgovore, zasebne svježe baze i bez paralelnog regresijskog paketa. Mjerenje početka završava kad se vidi kontrola za unos ručka, indikator je uklonjen i dnevnik više nije zauzet. Prvi klik završava vidljivim dijalogom.

| Medijan | Prethodno | Aktivno |
|---|---:|---:|
| Otvaranje Prehrane, desktop | 402 ms | 361 ms |
| Otvaranje Prehrane, mobitel | 387 ms | 382 ms |
| Otvaranje Prehrane, mobitel uz 4× sporiji CPU | 1.057 ms | 1.054 ms |
| Klik na unos, desktop | 92 ms | 55 ms |
| Klik na unos, mobitel | 89 ms | 78 ms |
| Klik na unos, mobitel uz 4× sporiji CPU | 264 ms | 273 ms |
| Prijelaz Trening → Laboratorij uz 4× sporiji CPU | 907 ms | 910 ms |
| Prenesena tijela frontend resursa do uporabivog dnevnika | 153.828 B | 142.540 B |

Početni dnevnik koristio je tri API zahtjeva po izdanju i profilu. Osam mjerenja daje opisni medijan u QA uvjetima. Prijenos je mjerljivo manji. Ova serija pokazuje različite promjene odziva prema profilu. Laboratorij na usporenom CPU-u ostaje prioritet. Trag početne verzije uključuje pojedinačnu ECharts funkciju od oko 266 ms te više dugih prolaza rasporeda. Sljedeća provjera treba odvojiti inicijalizaciju grafikona, obradu podataka i raspored te usporediti učinak raspoređivanja rada uz očuvane duboke poveznice, tipkovnicu, filter datuma i povratak na karticu.

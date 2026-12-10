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

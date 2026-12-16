# GPS-20261216-drink-icons-01

Izvorni commit `cbfea1ab39c1e8c658e455ddcb72adce4c21240d`. Prethodno izdanje `GPS-20261216-run-field-01` na `17c369c3e1e3ff8754e006053e692069d4c4068a`.

## Ikone pića u Prehrani

Dodan je automatski odabir za XIXO Tutti fruity i tri lokalne ilustracije za limenku, energetsko i gazirano piće. Pretraživanje ikona podržava dodatne nazive bez dijakritika. Raniji ručni izbor u pregledniku zadržava prednost. Nema izmjena nutritivnih zapisa, količina, poslužitelja ili sheme baze.

## Provjera

- Provjera tipova bez pogrešaka i upozorenja. Oba produkcijska builda imaju identične kontrolne zbrojeve svih 171 datoteka. Ciljane provjere u Chromiumu (20), Firefoxu (6) i WebKitu (2) prošle su na izoliranim podacima. Obuhvaćeni su zalihe, dnevnik, potrošnja, katalog od 87 ikona, ručna promjena i povrat na automatski odabir.
- Lokalno i preko Tailscalea potvrđena je promjena s generičkog pakiranja na limenku na postojećem retku, uz pretragu i povrat fokusa. Bez probnih upisa i pogrešaka konzole. Testirani su prikazi širine 862 i 390 px. Fizički uređaj ostaje OPEN.
- Po adresi je provjereno 171 aktivnih datoteka, 40 dodatnih resursa prethodne verzije i 153 API putanja. Stara kartica zadržala je upit i učitala dodatni modul. Integritet baze i kopije uredan, bez neispravnih stranih ključeva. Svih 53 tablica ostalo je nepromijenjeno.

## Povrat

Kopija baze, izvor, datoteke i snimke zaslona spremljeni su lokalno u `backups/GPS-20261216-drink-icons-01/`. Za izravan povrat iz ovog izdanja u produkcijskoj kopiji pokrenuti `py -3.14 -B backups/GPS-20261216-drink-icons-01/deliver.py rollback`. Postupak vraća prethodnu ulaznu stranicu i provjerava resurse. Uskladiti Git zasebnim povratnim commitom. Baza ostaje aktualna.

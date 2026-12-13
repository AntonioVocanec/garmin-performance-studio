# GPS-20261213-nutrition-micros-01

Aktivno izdanje slijedi GPS-20261213-overview-v11-01. Izvor aplikacije je `d3fda045cd439449b43bf46e1d5c12135ac2d1b3`. Verifikacijski commit dodaje samo zapis isporuke. Kontrolne sume izvora, paketa i resursa nalaze se u [manifestu](release-manifest.json), a rezultati u [zapisniku](verification.json).

## Izračun

- Moj dan i Trendovi koriste evidentirane obroke i uzete doze. U testu sa 100 mg magnezija iz obroka i 50 mg iz dodatka planirana večera prije je povisila dnevni prikaz na 350 mg. Dnevni prikaz sada pokazuje 150 mg. Planer zadržava projekciju od 350 mg. Evidentiranje obroka uključuje ga jednom.
- Deklaracija po porciji množi se uzetom količinom i dijeli veličinom porcije. Za deklaraciju po jedinici primjenjuje se uzeta količina, za osnovicu od 100 jedinica razmjerni dio. Koristi se spremljena deklaracija uz dozu. Planirane, preskočene i poništene doze ne sudjeluju.
- Zajedničko prepoznavanje naziva i masenih jedinica uklanja razdvojene retke poput Zinc i Cink. Različiti oblici vitamina A, folata i vitamina K ostaju razdvojeni. Iz mase kemijskog spoja ne zaključuje se masa elementa.
- Uvoz i čitanje zapisa podržavaju i izričite USDA vrijednosti za jod, fluorid, molibden, B5, biotin, folnu kiselinu, folat DFE i vitamin A u IU. Sačuvana deklarirana nula je podatak. Nedostupna količina ostaje nepoznata. Stariji zapisi u komadima koriste masu iz iste verzije. Recepti i pripremljene porcije koriste sačuvane količine sastojaka.
- Nema migracije, izmjene ciljeva ni prepisivanja dnevnika. Trendovi i dalje poštuju datume osobnih ciljeva.

## Provjera

- Završni backend prošao je 539 testova. Svelte provjera prošla je bez pogrešaka i upozorenja. Vite je upozorio na veličinu paketa. SHA-256 svih 164 frontend datoteka odgovara testiranom buildu i neovisnoj izgradnji.
- Chromium je pokrio 518 različitih scenarija. U glavnoj grupi prošlo je 504 od 510. Šest scenarija sa stanjem baze i dva scenarija mobilnog skrola izvedena su odvojeno. Jedan test AI proračuna prošao je pri ponavljanju u glavnoj grupi. Preostalih šest iz te grupe prošlo je dvaput na zasebnim bazama nakon dorade testova. Galerija čeka uklanjanje dijaloga, mobilni skrol šalje korisnički događaj, a dnevnik čeka zahtjev nakon otvaranja. Usklađene su i provjere proširenog prikaza vitamina te završetka učitavanja analize trčanja. Aplikacijski build ostao je isti.
- Ciljane provjere prošle su u Firefoxu (29) i WebKitu (9). Dodatni test na zasebnoj bazi s osobnim ciljevima usporedio je Moj dan i Trendove za cink i bakar. Na 320, 390 i 862 CSS px provjerene su vrijednosti iz hrane i dodataka. Fizički uređaj ostaje OPEN.
- Produkcijski pregled na lokalnoj i Tailscale adresi provjerio je zdravlje poslužitelja, HTML i sve resurse, prikaz izvora za dva datuma, prijelaz u Trendove i povratak. Za obje adrese usklađeno je 369 dnevnih redaka kroz 23 datuma, uz provjeru doza i nula. Pregled nije pisao u prehranu. Kartica otvorena prije aktivacije zadržala je upis i učitala odgođeni modul. Ostalo je dostupno 3817 starijih resursa, a za 39 iz prethodnog manifesta provjeren je i mrežni dohvat.
- SQLite kopija i aktivna baza prošle su provjere integriteta i stranih ključeva. Provjereno je 52 tablica bez izgubljenih prethodnih ključeva. 47 tablica ostalo je u cijelosti jednako. U pet tablica promijenila su se samo vremena sinkronizacije i posljednjeg očitanja plana. Povratak na datum iz predmemorije provjeren je prema prikazanom ukupnom cinku za svaki datum i odgovoru API-ja.

## Povrat

Privatna kopija baze, arhive izvora i oba frontenda te provjere nalaze se u `backups/GPS-20261213-nutrition-micros-01/`. Povrat prethodne aplikacije iz produkcijskog direktorija pokreće `py -3.14 backups/GPS-20261213-nutrition-micros-01/deploy.py rollback`. Skripta provjerava verzije, vraća prethodni HTML i izmijenjene poslužiteljske module, ponovno pokreće servis te provjerava prethodne resurse na obje adrese. Povrat UI-ja ne vraća bazu. Git povrat vodi se zasebnim revertnim commitom bez brisanja novijih zapisa.

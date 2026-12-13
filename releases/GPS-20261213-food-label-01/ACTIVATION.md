# GPS-20261213-food-label-01

Aktivirano 13. prosinca 2026. Aplikacijski commit `24029f84d334220dad1a6a4ed49dfd58d5b6ef32` uključuje prethodno izdanje `GPS-20261213-overview-v131-01` i polazište `d8b8057bdb8d63f50e66b049abfa1a4f6f07c763`.

## Korištenje

U Prehrani otvori Zalihe → Namirnice → Katalog namirnica → Dodaj iz fotografije deklaracije. Za postojeću namirnicu otvori njezine detalje → Uredi deklaraciju → Skeniraj nutritivnu deklaraciju. Na mobitelu su dostupni kamera u aplikaciji i galerija. Za kameru je potrebna sigurna veza i dopuštenje uređaja. Na računalu je dostupan odabir datoteke. Isti čitač koristi se i pri unosu uz barkod.

- Snimi nutritivnu tablicu i naslov stupca. Slanje jedne pripremljene fotografije u OpenAI zahtijeva privolu i koristi postojeću rutu, ograničenja i ključ ponovljenog zahtjeva. AI očitanje samo popunjava obrazac.
- Prednost ima stupac na 100 g ili 100 ml. Kad postoji samo porcija s jasno navedenom masom ili volumenom, poslužitelj preračunava odgovarajuće iznose faktorom 100 podijeljeno s veličinom porcije. Prikaz omogućuje provjeru preračuna. Volumen i masa ne zamjenjuju se međusobno.
- Provjeri proizvod, jedinice, iznose i definiciju UH. Nula je podatak. Nedostupna vrijednost ostavlja prethodno polje ili prazninu. Usporedba pokazuje zadržana polja. Možeš poništiti očitanje ili ručno ispraviti nacrt. Postojeća namirnica zahtijeva potvrdu i spremanje nove verzije.
- Potvrđeno spremanje dodaje lokalni JPEG bez metapodataka vezan uz verziju. Aditivna tablica `nutrition_label_photos_v1` nastaje unutar transakcije pri prvom spremanju slike. PRAGMA user_version ostaje 21. Fotografija se na zahtjev učitava u katalogu uz povećanje do 400 %. Binarni sadržaj ne vraća se u popisu namirnica, receptima ni dnevniku.

## Provjere

- Na izoliranoj kopiji prvo spremanje fotografije stvorilo je jednu novu verziju uz nepromijenjen sadržaj 27 drugih prehrambenih tablica. Potvrđeni su integritet i strani ključevi. Testirani su pogrešan JPEG, sukob verzija, ručno uređivanje, različite osnovice, porcije, nepotpuni podaci, poništavanje i čitanje fotografije nakon ponovnog otvaranja.
- Identičan proizvodni build u dva prolaza. Typecheck bez pogrešaka i upozorenja. Backend 586 testova. Chromium 273 različita scenarija za prehranu, zalihe, dodatke i Pregled V1. 266 prošlo je u zajedničkom pokretanju, jedan offline scenarij u svojoj konfiguraciji i šest na zasebnim bazama. Test AI limita prošao je nakon ponavljanja i još tri puta odvojeno. U prvoj seriji testova ispravljena je provjera razmaka uz strelicu za porcije pa je zajednički paket ponovljen. Dodatno 6 prolaza skeniranja i 3 provjere kataloga i povijesti. Ciljano Firefox 40 i WebKit 17.
- Testovi koriste simulirane odgovore OpenAI-ja i sintetičke fotografije. Kamera s testnim videom provjerena je u Chromiumu. Fizički uređaj i točnost stvarnog očitanja ostaju OPEN. Za provjeru na uređaju snimi tablicu preko HTTPS-a, usporedi osnovicu, vlakna i UH s ambalažom te provjeri ponovno otvaranje i povećanje fotografije nakon potvrde.
- Produkcija lokalno i preko Tailscalea vraća ispravan health, svih 164 datoteke i 41 resurs prethodnog izdanja koji se razlikuje. Potvrđeni su unos nove namirnice do pregleda obrasca, otvaranje i prekid skeniranja postojeće deklaracije, raspored pri 320, 390 i 862 px, ranije otvoreni tab i odgođeno učitavanje. Bez HTTP i konzolnih pogrešaka te bez upisa u prehranu. Potvrđena je jednakost kataloga, recepata i provjerenih dnevnih podataka na 23 datuma prije i nakon aktivacije. Integritet SQLite uredan, 0 povreda stranih ključeva, nijedan izgubljen ključ u 52 tablice. U sedam tablica razlikovala su se samo vremena sinkronizacije.

## Povrat

Kopija prije aktivacije, izvor, oba paketa i manifest nalaze se u `backups/GPS-20261213-food-label-01/`. Za povrat ovog izdanja pokreni iz produkcijskog korijena `py -3.14 backups/GPS-20261213-food-label-01/deploy.py rollback`. Postupak provjerava stanje, vraća prethodne Python module i HTML te provjerava prethodne resurse. Ne vraća staru bazu. Raniji kod ne prikazuje spremljene fotografije, ali ih povrat ne briše. Git uskladi povratnim commitom.

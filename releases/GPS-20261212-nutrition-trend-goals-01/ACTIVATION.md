# GPS-20261212-nutrition-trend-goals-01

Aktivacija i provjere završene su 2026-12-12T19:06:46.795575+01:00. Aplikacijski commit je `c4f22fb80a0221c8350f711905c678dbd79257fc`. Izdanje slijedi `GPS-20261212-nutrition-trends-v3-02` s Git polazištem `cd7d0a95df49c3b17472847e5365afd4240068a4`.

## Prehrana → Trendovi → Dnevni prosjeci

Šest osnovnih kartica ostaje dostupno. U izborniku **Moj dan → ⚙ Profil i ciljevi prehrane → Neobavezni nutritivni ciljevi** možeš uključiti gornju granicu dodanih šećera i osobne ciljeve za 27 vitamina i minerala. Odaberi **Spremi profil**. Kartice se prikazuju za razdoblje u kojem je cilj bio aktivan. Prikaz razlikuje osobni cilj i gornju granicu.

Prosjek dodatnog nutrijenta obuhvaća dane s uključenim ciljem i dostupnom usporedivom količinom. Nedostupna vrijednost ostaje nepoznata. Za svaki se dan koristi tadašnji cilj, s pripadajućim jedinicama i oblicima nutrijenata. Za dodatke se čitaju evidentirane doze sa statusom taken i pripadajućom spremljenom deklaracijom. Slike se ne učitavaju. Svi podaci dolaze postojećim zahtjevom za Trendove.

## Provjera isporuke

- Isti odobreni skup od 12 datoteka. 333 backend testa. Ciljana regresija 13 skupina u Chromiumu i Firefoxu, po 91 prolaz. Dodatno po dva integracijska scenarija za svaki preglednik u izoliranom QA okruženju. Uključivanje, spremanje i uklanjanje ciljeva testirano je sa sintetičkim dnevnikom. Godišnji prikaz sa sve 34 kartice na 320 px testiran je sa simuliranim podacima.
- Ponovljeni typecheck imao je 0 pogrešaka i 0 upozorenja. Ponovljeni produkcijski build podudara se po SHA-256 za svih 159 datoteka.
- Nakon restarta preko postojećeg zadatka provjereni su health i isti skup API putanja. Paralelne lokalne izmjene ostale su izvan izdanja. Tijekom pokretanja za modul app poslužio je neizmijenjeni izvor iz Git commita u privremenom paketu. Odmah nakon pokretanja paket je premješten u privatnu mapu kopije. Radni app.py ostao je na mjestu. Prije naknadnog restarta provjeri paralelne izmjene poslužitelja.
- Na lokalnoj i Tailscale adresi provjereno je po 159 datoteka te po 33 prethodnih resursa. U ranije otvorenom tabu provjereno je odgođeno učitavanje grafikona uz očuvan datum.
- Produkcijski Chromium na obje adrese čitao je podatke bez spremanja profila. Provjera je obuhvatila postavke, podudaranje kartica s ciljevima za razdoblje, vlakna i izvori, odabir dana, filtri, povratak, grafikon i tablica za sedam dana te širine 320, 390, 862 i 1366 px. Jedno čitanje sažetka pri otvaranju Trendova, bez čitanja tog sažetka u Moj dan. Bez HTTP i konzolnih pogrešaka u provjerenim tokovima.
- Fizički Android i iPhone ostaju OPEN. Provjeri otvaranje postavki, čitljivost kartica i odabir dana na stvarnom uređaju.
- SQLite kopija i aktivna baza prošle su integrity_check i foreign_key_check. Verzija sheme ostala je 21. Od 49 uspoređenih tablica u 44 sadržaj je identičan. Preostale razlike su vremenske oznake sinkronizacije. Nema nestalih ključeva ni promjene broja redaka.

## Povrat

Lokalna mapa `backups/GPS-20261212-nutrition-trend-goals-01/` sadrži provjerenu kopiju `before.sqlite3`, prethodni izvor, prethodni manifest, izvorne datoteke i pakete prije i nakon aktivacije. Prije povrata provjeri da je ovo izdanje još aktivno i da nema novijih izmjena na istim putanjama. Iz korijena produkcijske kopije pokreni `py -3.14 backups/GPS-20261212-nutrition-trend-goals-01/deploy.py rollback`. Skripta vraća prethodni HTML i dva Python modula, ponovno pokreće poslužitelj i provjerava prethodne resurse na obje adrese. Ostavlja bazu i novije unose na mjestu. Za trajni povrat uskladi Git zasebnim povratnim commitom nakon pregleda izmjena.

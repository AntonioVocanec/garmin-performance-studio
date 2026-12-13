# GPS-20261213-usda-carbs-01

Aktivirano 13. prosinca 2026. Aplikacijski commit `ee77cecadf376ba5a0624ad7834e51c1af834b45` uključuje prethodno izdanje `GPS-20261213-run-effort-01`. Polazište za povrat je `b888804f774a72fc02c6f282b837fd0b372a3aac`.

## Ugljikohidrati

Usporedba s ciljem bila je nedostupna kada USDA zapis nije imao potvrđenu definiciju UH. Pri čitanju aplikacija sada provjerava sastav i izvor, uključujući USDA 1005 i 1079. Za američke proizvode koristi provjerene zapise s identifikatorom, nazivom, količinama i podacima o porciji. Katalog prikazuje izvor i osnovu preračuna. Preračun koristi postojeću metodu i označen je kao procjena. Vlakna se od ukupnih UH oduzimaju jednom. Sačuvani su izvorna deklaracija, ručne izmjene i verzije recepata. Bez migracije i bez novih vanjskih dohvata pri prikazu.

- Dokaz o definiciji postoji za 27 FNDDS i 29 američkih deklaracija. Od 56 zapisa za 47 je moguć preračun, uključujući 14 s navedenom nulom za vlakna.
- Za četiri volumenske porcije nije potvrđena masa. Za još pet deklaracija nedostaju vlakna. Dva dodatna zapisa iznad 100 g UH na 100 g nisu prihvaćena. Za povezivanje s konkretnim pakiranjem treba usporediti deklaraciju i GTIN.
- Na 23 datuma broj pojedinačnih unosa s potpuno usporedivim UH porastao je s 10 na 51 od 107. Promijenile su se i procjene za djelomično usporedive recepte. Provjerena je dosljednost dnevnika i trendova na izoliranoj kopiji. Produkcijski odgovori za katalog, recepte i dnevnike odgovaraju očekivanim rezultatima na obje adrese.

Izvori su [USDA metodologija](https://fdc.nal.usda.gov/Foundation_Foods_Documentation/), [USDA podaci proizvođača](https://fdc.nal.usda.gov/GBFPD_Documentation/) i [FDA vodič za deklaracije](https://www.fda.gov/media/81606/download).

## Provjere konačnog izdanja

- Backend 581/581, provjera tipova bez upozorenja i pogrešaka. Ponovljena izgradnja repro4 odgovara testiranim SHA-256 za svih 164 datoteke. Prva ponovljena izgradnja repro2 razlikovala se i nije isporučena.
- Chromium 266 različitih scenarija za prehranu, zalihe, dodatke i Pregled V1. Od 260 u zajedničkom pokretanju 259 je prošlo, uključujući jednu ponovljenu provjeru položaja trake mikronutrijenata nakon promjene širine. Ta je provjera prošla i pet puta zasebno. Preskočeni offline scenarij prošao je u vlastitoj konfiguraciji i šest scenarija u izdvojenim bazama. Dodatno su prošla 3 ciljana i 10 ponovljenih scenarija. Firefox 37 i WebKit 14 ciljanih provjera. Fizički uređaj ostaje OPEN.
- Lokalno i preko Tailscalea potvrđeni su health, 164 datoteke izdanja i 39 prethodnih resursa koji se razlikuju. Chromium pri 320, 390 i 862 px provjerio je prikaz. Nije bilo pogrešaka ni upisa u prehranu. Ranije otvoren lokalni tab sačuvao je pretragu i učitao odgođeni modul.
- SQLite prije i poslije ima uredan integritet i 0 povreda stranih ključeva. U 52 tablice nema izgubljenih ključeva. U 45 je sadržaj jednak, u preostalih sedam promijenila su se samo vremena sinkronizacije. Prehrambene tablice ostale su jednake.

## Povrat

Provjerena kopija baze, izvor, manifest i obje verzije frontenda nalaze se u `backups/GPS-20261213-usda-carbs-01/`. Za povrat ovog izdanja iz korijena produkcije pokreni `py -3.14 backups/GPS-20261213-usda-carbs-01/deploy.py rollback`. Postupak provjerava stanje, vraća prethodni HTML i učitane Python module te provjerava prethodne resurse na obje adrese. Ne zamjenjuje bazu ni Git povijest. Nakon povrata uskladi Git zasebnim povratnim commitom.

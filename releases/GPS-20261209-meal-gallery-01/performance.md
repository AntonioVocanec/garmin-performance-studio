# Radnje obroka i galerija

Izdanje `GPS-20261209-meal-gallery-01`, izvor `db4c2547498c426204f0f4950a66e03f85a06a24`. Aktivno lokalno i preko Tailscalea.

## Radnje u dnevniku

Izbornik uz kalorije dostupan je i na sažetoj kartici. Otvara barkod, AI unos, dodavanje ili pregled fotografija, sažetak i potvrdu grupnog brisanja. Zadržani su kompaktni prečaci za barkod i AI iz obrasca za unos. Grupno brisanje provjerava prikazane unose te u jednoj transakciji poništava knjiženja i obrađuje povezane planove. Fotografije su vezane uz datum i obrok.

Spremanje prolazi kroz odabir, kompresiju i upload. Tek nakon potvrde poslužitelja dnevnik dobiva novu minijaturu i zatvara se prozor za dodavanje. Zamjena ili brisanje pojedine slike ostavlja galeriju otvorenom dok ima fotografija. Neuspjeli upload zadržava odabir za ponovni pokušaj. Ključ operacije sprječava duplikate nakon izgubljenog odgovora.

## Model, migracija i povrat

SQLite shema 18 čuva izvorni JPEG i minijaturu u istom retku, zajedno s identifikatorom, datumom obroka, vrstom obroka, redoslijedom i dimenzijama. Vrijeme snimanja stare baze nije bilo zabilježeno pa je vrijeme dodavanja starog zapisa nepoznato. Svako novo spremanje ima oznaku vremena. Najviše tri slike dopuštene su pod istom transakcijskom zaštitom kao i idempotentne operacije. Baza u sigurnosnoj kopiji sadrži i fotografije.

Produkcijski broj fotografija 1 → 1. Provjereni su identitet, datum, obrok i sažetak izvornih bajtova, sadržaj minijatura, SQLite integritet te strani ključevi. Svih 30 tablica prehrane podudara se s kopijom neposredno prije migracije. Između početne kopije i migracije u aplikaciji je potvrđen jedan dan. Ta je potvrda sačuvana.

Sigurnosna kopija i prethodni build nalaze se u direktoriju backups/GPS-20261209-meal-gallery-01 na poslužitelju. Brzi povrat koristi prethodni index i zadržane resurse. Kompatibilne rute podržavaju staro sučelje i štite višečlane galerije. Za potpuni povrat na shemu 17 zaustaviti servis, pokrenuti `python scripts/rollback_meal_gallery.py <trenutna-baza> <nova-sigurnosna-kopija>`, vratiti prethodni aplikacijski kod i ponovno pokrenuti servis. Postupak radi nad aktualnom bazom. Staro sučelje dobiva prvu sliku, dodatne slike i njihove metapodatke čuva pomoćna tablica. Sljedeća migracija u verziju 18 vraća kolekciju. Povrat i ponovna migracija provjereni su na izdvojenoj kopiji.

## Performanse

Medijani iz 20 ponavljanja svake kombinacije. Cjelovite raspodjele (p50, p95 i maksimum), broj zahtjeva, dugi zadaci, TBT i pomaci rasporeda nalaze se u [benchmark.json](benchmark.json).

| Mjerenje | Prije | Poslije |
|---|---:|---:|
| Prvi dnevnik, računalo (ms) | 359.06 | 364.86 |
| Prvi dnevnik, CPU 4× (ms) | 878.92 | 880.72 |
| Blokiranje, CPU 4× (ms) | 171.5 | 173.5 |
| Novi datum, spora mreža (ms) | 230.44 | 230.27 |
| Povratak na datum, spora mreža (ms) | 7.53 | 7.69 |
| Prvi ulazak u Pregled (ms) | 219.17 | 214.59 |
| Fotografija u dnevniku pri širini 390 px (bajtovi) | 365460.0 | 1249.0 |
| Otvaranje galerije na 390 px (ms) | 21.65 | 36.23 |

Dnevnik prethodno preuzima izvorni JPEG već pri prikazu kruga. U novoj verziji dnevnik preuzima samo minijaturu od najviše 96 px, a otvaranje galerije uključuje prvi dohvat većeg JPEG-a. Otvaranje novog izbornika na 390 px ima medijan 30.51 ms.

## Provjere

Prošli su typecheck, produkcijski build, 198 backend testova te 232 Chromium i 232 Firefox testova. Provjereni su konkurentni upisi, ponovno slanje nakon izgubljene potvrde, promjena datuma za vrijeme uploada, ograničenje od tri slike, zamjena, uklanjanje, sažetak, povrat zaliha, brisanje zadnje slike, orijentacija i nečitljivi formati. Scenarij povlačenja fotografije ponovljen je nakon popravka simuliranog dodira. Firefoxovi izdvojeni testovi navigacije, kupovine i AI procjene fotografije ponovljeni su nakon isteka vremena pri paralelnom izvođenju. Provjereni su i položaj skrolanja, povrat fokusa i otkazivanje odabira fotografije. Testirane širine su 320, 360, 390 i 1440 px. WebKit na 390 px: PASS. Fizički povrat iz Android/iOS kamere nije verificiran.

Na produkciji provedene su isključivo provjere čitanja. Hashovi frontend resursa, statusi modula i broj prikazanih galerija navedeni su u [local-activation.json](local-activation.json).

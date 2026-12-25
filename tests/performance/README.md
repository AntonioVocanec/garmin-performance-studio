# Mjerenje dnevnika prehrane

Pokreni u izdvojenoj radnoj kopiji s lokalnim produkcijskim buildom i testnom SQLite bazom. Benchmark mijenja status dovršenosti testnog dana. Za svako mjerenje koristi svježu kopiju iste baze, jedan aktivan benchmark i novu oznaku mjerenja u `BENCH_VERSION`. Rezultati se dopisuju u datoteke pod `tmp/`.

```powershell
pnpm build
$env:BENCH_VERSION='candidate-1'
pnpm exec playwright test -c playwright.performance.config.ts refinement-bench.spec.ts refinement-trace.spec.ts
pnpm exec playwright test -c playwright.performance.config.ts refinement-resilience.spec.ts --workers=5
pnpm exec playwright test -c playwright.performance.config.ts refinement-prefetch.spec.ts
```

Svaki scenarij navigacije i mutacije ponavlja se 20 puta po konfiguraciji. Chromium otvara novi kontekst za svaki niz od pet interakcija. Maketa energetskog endpointa kasni 200 ms. Test koristi stvarne lokalne zapise dnevnika i profila. Mjeri vrijeme do vidljivog gumba za ručak i završetka zauzetog stanja. Mrežno vrijeme obuhvaća interval između prvog zahtjeva i završetka posljednjeg opaženog odgovora. CDP mjeri procesorsko vrijeme i layout, a PerformanceObserver bilježi duge zadatke i pomake rasporeda. Za promjenu datuma svaki se put koristi isti mjesni ISO datum. Mreža je u sporom profilu ograničena na 80 ms latencije i 750 kB/s preuzimanja, a mobilni CPU profil koristi četverostruko usporenje.

Matrica kvarova radi četiri ponavljanja u pet neovisnih konteksta za svaki uvjet. Mjeri se trenutak kad dnevnik postane dostupan, a zatim se neovisno provjerava završetak očitanja aktivnosti. Dnevni zahtjev ima ograničenje od 12 sekundi. Umjetna kašnjenja do 10 sekundi moraju vratiti traženi datum. Prekid veze, istek i odgovor 503 moraju prikazati nedostupnost bez ostatka prethodnog datuma. Trace se može otvoriti u Performance prikazu Chromium DevTools. Eksperiment učitavanja susjednih datuma simulira već pripremljen lokalni dnevnik, uz isti aktivni energetski zahtjev.

## Prijelazi između glavnih modula

U izdvojenoj radnoj kopiji posluži odabrani produkcijski build s testnom bazom. Za svako izdanje postavi zasebnu oznaku i pokreni isti scenarij.

```powershell
$env:BENCH_VERSION='navigation-candidate'
pnpm exec playwright test -c playwright.performance.config.ts module-navigation.spec.ts --workers=1
```

Scenarij po konfiguraciji otvara 20 novih konteksta Chromiuma. Mjeri prvi uporabivi dnevnik, prvi stvarni klik na unos, hladnu i toplu navigaciju četirima modulima, promjene datuma i povratak nakon prekida izvora. Uspoređuj isti viewport, usporavanje CPU-a, mrežu i odgovore izvora. Rezultati i Chromeov trag za četverostruko usporeni CPU spremaju se u `tmp/navigation-<oznaka>.jsonl` i `tmp/trace-<oznaka>.json`.


## Latencija produkcijskog Pregleda

U korijenu izdvojene radne kopije pokreni sljedeću naredbu s dva ovlaštena izvora iste verzije. Zamijeni datum datumom s usporedivim zapisima. Mjerenje otvara nove kontekste i naizmjenično mijenja redoslijed preglednika i adresa. U svakoj kombinaciji ponavlja prvi ulazak iz dnevnika, povratak uz valjan cache i ručno osvježavanje istog dana.

```powershell
node tests/performance/production-latency.cjs naziv-mjerenja http://127.0.0.1:8787 https://ime-posluzitelja 2026-12-06 20
```

Trajanja, veličine i statusi izvora spremaju se u `tmp/latency-naziv-mjerenja.jsonl`. Nova oznaka pokreće zasebnu seriju. Ista oznaka nastavlja prekinutu seriju. Firefox izvještava o vremenu od parsiranja do potvrđenog prikaza. Chromium dodatno izvještava o JavaScriptu, stilu i layoutu putem CDP-a.

## Usporedba Pregleda i Prehrane prije i poslije izmjene

Koristi izdvojenu radnu kopiju bez privatnih postavki i bez pristupnih podataka. U njoj izgradi kandidata u `dist/`. Prethodni provjereni build raspakiraj u `tmp/compare/dist/` tako da je u toj mapi izravno `index.html`. Usporedi SHA-256 svih datoteka s manifestima prije mjerenja. Za ponavljanje mjerenja na čistim podacima koristi novu radnu kopiju. Datoteke rezultata za iste profile zamjenjuju se pri ponavljanju.

```powershell
pnpm install --frozen-lockfile
pnpm build
$env:BENCH_COUNT='10'
pnpm exec playwright test -c playwright.compare.config.ts
```

Dva lokalna poslužitelja na portovima 8878 i 8879 koriste isti backend i zasebne probne baze. Provedi test bez drugih zahtjevnih procesa. U svakom paru promijeni se redoslijed izdanja. Prvi par za svaku ulaznu stranicu i profil služi zagrijavanju. Svaki je ulazak u novom kontekstu Chromiuma bez servisnog radnika. Odgovor za Pregled kasni 160 ms, a Garminova energija 250 ms. Lokalne rute prehrane koriste izdvojenu bazu. Profili obuhvaćaju 1440 × 900, 390 × 844 i istu mobilnu širinu s četverostrukim usporenjem procesora ili s 80 ms latencije i 750 kB/s preuzimanja.

Rezultati `tmp/compare/*.jsonl` bilježe vrijeme do vidljivog prikaza dana, dostupnog dodavanja ručka ili spremnog Kataloga, ovisno o scenariju. Mjerenje uključuje prvi prijelaz u drugi tab i povratak u prvi. Početak je navigacija ili slanje događaja klika. Kraj je prva provjera u okviru iscrtavanja koja utvrdi da je sadržaj spreman. Broj zahtjeva uključuje i kratko razdoblje promatranja nakon spremnosti. `assetBytes` obuhvaća komprimirana tijela dovršenih preuzimanja pod `/assets/` u intervalu. `tbt` i `cls` opisuju blokiranje i neočekivane pomake samo do spremnosti. Nisu cjelodnevne terenske metrike.

## Provjera dugotrajnog rada

Za čistu testnu bazu i lokalni build može se povećati broj promjena datuma i obilazaka četiri cjeline. Isti se niz izvodi na staroj i novoj verziji uz zasebne oznake i jednake postavke.

```powershell
$env:BENCH_VERSION='fe25-candidate'
$env:SOAK_CYCLES='300'
pnpm exec playwright test -c playwright.performance.config.ts refresh-soak.spec.ts
```

Uzorci se uzimaju svakih 20 ciklusa nakon čišćenja memorije. Uspoređuj jednake položaje u nizu otvaranja. Količina podataka u prikazu ovisi o posljednjem otvorenom alatu. Drugi scenarij 20 puta otvara Endurance Score, potvrđuje uklanjanje platna nakon svakog zatvaranja i provjerava povratak u dnevnik nakon prekida mreže. Za usporedbu s izdanjem prije uvođenja otpuštanja platna koristi prvi scenarij, `-g "repeated navigation"`.

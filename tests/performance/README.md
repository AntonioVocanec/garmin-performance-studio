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

Matrica kvarova radi četiri ponavljanja u pet neovisnih konteksta za svaki uvjet. Za provjeru starog izdanja postavi `BENCH_VERSION=before` kako bi se očekivalo staro ponašanje dugih odgovora. Trace se može otvoriti u Performance prikazu Chromium DevTools. Eksperiment učitavanja susjednih datuma simulira već pripremljen lokalni dnevnik, uz isti aktivni energetski zahtjev.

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

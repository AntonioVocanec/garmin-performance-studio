# GPS-20261213-usda-coverage-01

Aktivni izvor je `e33bf41c5f1d159aed28df89a24d12045328c6c2`. Prethodno izdanje je `GPS-20261213-overview-v11-02`. [Manifest](release-manifest.json) sadrži kontrolne zbrojeve, a [provjere](verification.json) rezultate verifikacije.

## Pokrivenost

U kartici Moj dan otvori djelomičan zbroj u Vitaminima i mineralima pa odaberi „Što nedostaje u zbroju?”. Prikaz povezuje stvarne unose i njihove sastojke sa zapisima u [FoodData Central](https://fdc.nal.usda.gov/api-guide/). Izričita nula ulazi u zbroj. Prazno polje ostaje nepoznato. Kod djelomičnog zbroja oznaka ≥ označava poznati dio unosa. Doprinos potvrđenog dodatka ostaje vidljiv i ako dio hrane nema deklariran taj vitamin ili mineral.

Za 12 provjerenih USDA zapisa dostupna je zasebna usporedba sličnih namirnica iz SR Legacy. Usporedba provjerava ID, opis, vrstu zapisa, jedinicu, osnovicu i dostupnost mase. Procjene se računaju na stvarnu količinu iz recepta ili pripreme i pojedeni dio porcije. Izvor i usporedni zapis imaju odvojene poveznice. Vrijednosti iz drugog proizvoda, verzije ili oblika nutrijenta ne mijenjaju povijesnu deklaraciju, dnevne postotke, osobne ciljeve ili Trendove. Nema novih mrežnih poziva dok se dnevnik učitava. Detalji o prazninama nisu dio povijesnih snimki.

## Provjera i aktivacija

- 551 backend test. Svelte provjera bez pogrešaka i upozorenja. Produkcijski build s postojećim upozorenjem o veličini paketa. Ponovljena izgradnja istom naredbom reproducirala je sve 164 datoteke. Zasebni pokušaj pozivom Vitea s drugim parametrima dao je različite hashove i nije korišten za isporuku.
- Chromium je pokrio svih 527 različitih scenarija. U glavnoj grupi od 519 prošlo je 517 izravno, povratak u Prehranu prošao je pri ponavljanju, a preskočeni offline scenarij prošao je zasebno u predviđenoj konfiguraciji za Pregled. Šest provjera sa stanjem baze i dva testa mobilnog skrola provedeni su odvojeno. Firefox 30 i WebKit 10 ciljano. Fizički uređaji OPEN.
- Localhost i Tailscale provjereni su zasebno, uključujući 164 datoteke po adresi, 40 datoteka prethodnog izdanja, ranije otvorenu karticu, promjenu datuma, iznose dodataka, procjene i povratak iz Trendova. Kontrolni zbroj postojećih dnevnih vrijednosti, izvora i oznaka potpunosti uspoređen je prije i nakon aktivacije. Korisnički zapisi ostaju izvan Gita.
- SQLite integritet prošao je na kopiji i aktivnoj bazi. Nema povreda stranih ključeva ni izgubljenih prethodnih ključeva u 52 tablice. U pet tablica promijenila su se samo vremena sinkronizacije.

## Povrat

Provjerena SQLite kopija i prethodni izvor i frontend nalaze se u privatnom direktoriju `backups/GPS-20261213-usda-coverage-01/`. Povrat aplikacije iz produkcijskog direktorija pokreće `py -3.14 backups/GPS-20261213-usda-coverage-01/deploy.py rollback`. Skripta vraća prethodne izmijenjene Python module i ulazni HTML, ponovno pokreće servis te provjerava resurse. Novi modul referenci ostaje neaktivan. Baza se ne vraća automatski. Git povrat se po potrebi bilježi zasebnim commitom.

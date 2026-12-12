# GPS-20261212-overview-integrity-01

Pregled je aktiviran 12. prosinca 2026. Aplikacijski commit je `bae49e55d7c7a7471951f0769dcce99d9b742064`. Prethodno aktivno izdanje je `GPS-20261212-catalog-consumption-01` na commitu `2b81477c4061305f2c1eab103db98ca5856d76ec`.

## Pregled

Dnevni prikaz, povijest i trendovi dosljedno vežu mjerenja uz datum i uklanjaju ponovljene zapise. Ciljevi aktivnosti razlikuju stvarnu nulu, nedostajuće podatke i djelomičan zbroj. Oporavak provjerava jesu li prisutni svi datumi odabranog razdoblja. Pregled budućeg dana ističe plan treninga. Poveznice na san izravno otvaraju pojedinosti, a prikaz vremena nudi ponovni pokušaj ako se modul ne učita.

## Provjera isporuke

- Prošla su 362 Python testa, 175 odabranih scenarija u Chromiumu i 37 u Firefoxu. Svelte i TypeScript prošli su bez pogrešaka i upozorenja. Dvije izgradnje dale su iste SHA-256 sažetke za svih 159 datoteka. Vite i dalje javlja upozorenje o veličini paketa ECharts.
- Nakon ponovnog pokretanja zadatka Garmin Performance Studio potvrđeno je svih 159 datoteka izdanja i još 36 datoteka prethodnog izdanja preko lokalne i postojeće Tailscale adrese. Stari resursi sa sažetkom u imenu ostali su dostupni otvorenim karticama.
- Chromium je na obje adrese provjerio datum i pokrivenost aktivnosti, prikaz na širinama 320, 390, 768 i 1366 px, otvaranje i zatvaranje prognoze, oporavak za 14 i 28 dana te put od Pregleda do detalja sna i natrag. Nije bilo pogrešaka u provjerenim tokovima. Fizički mobitel nije testiran.
- Baza i sigurnosna kopija prošle su provjeru integriteta i stranih ključeva. Shema je ostala na verziji 21. Nakon restarta sadržaj svih 49 tablica bio je nepromijenjen. Pri otvaranju Pregleda promijenile su se samo vremenske oznake dohvata i provjere u šest tablica. Svi ključevi i ostale vrijednosti sačuvani su.

[Manifest izdanja](release-manifest.json) · [Rezultati provjera](verification.json)

## Povrat

Privatna mapa `backups/GPS-20261212-overview-integrity-01/` sadrži prethodne izvore, ulazni HTML, oba paketa sučelja, kopiju baze i postupak za povrat. Dok je ovo izdanje aktivno i radno stablo za praćene datoteke čisto, iz produkcijske mape pokreni `py -3.14 backups/GPS-20261212-overview-integrity-01/deploy.py rollback`. Skripta provjerava aktivne datoteke, vraća prethodni HTML, stvara povratni Git commit za aplikacijski kod, ponovno pokreće isti zadatak i provjerava obje adrese. Baza i naknadni unosi ostaju sačuvani. Postupak povrata nije pokretan u produkciji.

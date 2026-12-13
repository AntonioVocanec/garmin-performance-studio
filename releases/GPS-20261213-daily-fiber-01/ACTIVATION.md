# GPS-20261213-daily-fiber-01

Aktivirano 13. prosinca 2026. Aplikacijski commit `6f30ba507ff430ac00034caf5de0745031e379cc` nad `f6cbc28a2d105da743f9cddbf06f15a3254796ca`. Prethodno aktivno izdanje `GPS-20261213-trends-v8-02`. Manifest navodi kontrolne zbrojeve izvornog koda, zatečene lokalne komponente, ovisnosti i isporučenog frontenda.

## Vlakna u dnevniku

Moj dan ranije je dohvaćao pokrivenost bez USDA dopuna koje su bile dostupne Trendovima. Pregled obroka dodatno je pretvarao potpuno nepoznatu količinu u nulu. Dnevnik sada koristi isti izračun iz spremljenih deklaracija i provjerenih referenci. Izričita nula ima prednost. Za nepokrivene sastojke čuvaju se razlog i granica poznate količine. Količina u gramima množi se vrijednošću na 100 g i dijeli sa 100. Recepti i pripremljeni obroci koriste količinu sastojka za stvaran broj porcija.

Zbroj s procjenom odvojen je od strogo evidentiranog zbroja. Napredak i preostali grami računaju se prije zaokruživanja prikaza. Obroci u planeru uključuju plan kao i dosad, a prikaz pojedenog i njegovi detalji koriste zasebne zbrojeve evidentiranih unosa. Nema izmjene deklaracija, dnevnika, ciljeva, formule ugljikohidrata ni migracije.

## Provjere

- Izolirani Python paket prošao je 413 testova. Provjera tipova završila je bez pogrešaka i upozorenja. Produkcijski build prošao je provjere. Zasebna ponavljanja Vite builda pokazala su varijacije minificiranih oznaka i hashova. Ponovljeni build reproducirao je svih 161 datoteku. Aktiviran je izvorni testirani artefakt.
- Chromium je pokrio 431 od 431 različitih scenarija prema popisu testa. U zajedničkom prolazu prošlo je 424 od 425. Novi test tražio je točan razmak uz razdjelnik i prošao je zasebno nakon prilagodbe te provjere. Šest scenarija sa zajedničkim postavkama prošlo je u zasebnim bazama.
- Ciljani Firefox prošao je 25 od 25 nakon iste prilagodbe. WebKit je prošao 4 od 4 nakon postavljanja obroka u vidljivo područje prije klika. Oba završna scenarija vlakana ponovno su prošla u sva tri preglednika. Nakon izrade testiranog builda mijenjan je samo testni kod.
- Lokalna i Tailscale adresa prošle su health i SHA-256 provjeru HTML-a i resursa, 161 po adresi, uz 39 datoteka specifičnih za prethodni build. Zadržani su raniji resursi otvorenih tabova. Tab otvoren prije aktivacije zadržao je pretragu i učitao odgođeni modul potrošnje.
- Uspoređeni su odgovori dnevnika, Trendova i spremljenih recepata na obje adrese kroz sedam dana. Zbrojevi po unosu, obroku i danu podudaraju se. Provjereni su napredak, promjena datuma, detalji, sažetak obroka i povratak iz Trendova bez upisa u prehranu ili pogrešaka konzole i HTTP-a. Širine prikaza bile su 320, 390 i 862 CSS px.
- SQLite kopija i aktivna baza imaju uredan integritet i nula povreda stranih ključeva. Od 49 tablica 46 je bilo potpuno jednako. Promjene su se odnosile samo na runna_plan.last_seen, health_observations.fetched_at i health_fetches.attempted_at. Nema izgubljenih ključeva.
- Fizički uređaj ostaje OPEN. Na telefonu otvoriti Moj dan, proširiti vlakna, provjeriti obrok i sažetak, promijeniti datum i usporediti iznos s procjenom u Trendovima.

## Povrat

Privatni lokalni direktorij `backups/GPS-20261213-daily-fiber-01/` sadrži provjerenu kopiju `before.sqlite3`, prethodni izvor, resurse, manifest, patch i operativne skripte. Dok je aktivno ovo izdanje, iz produkcijskog korijena izvršiti `py -3.14 backups/GPS-20261213-daily-fiber-01/deploy.py rollback`. Skripta provjerava polazište, vraća prethodni HTML i promijenjene Python module te ponovno pokreće servis. Provjeriti obje adrese i odvojeno uskladiti Git povratnim commitom. Baza se ne vraća pri povratu koda, čime se čuvaju novi korisnički zapisi.

# Trening & Load V3.1

GPS-20261217-training-load-v31-01 · DEPLOYED & VERIFIED · 2026-12-17T13:09:56+01:00

Prethodno izdanje `GPS-20261217-run-analysis-v2-maintenance-01` na `e8cadad63e48084cf25456187c8879555c4f7d0b`. Implementacija `c43800b489e1ba6e713dd9bc5e549292b502ea84`. SHA-256 manifesta `1d8cdf302f0996d160d6b4d4da8c56b7384f540baab2ffbaf3fb0874dcb4f85a`.

## Opseg i provjere

VO₂ Max nalazi se između Analize trčanja i Running Economyja. Pregled i Forma vode na jedan detaljni prikaz. ECG očitanja su u Oporavku nakon Pulse Oxa. Laboratorij sadrži Nalaze. Poslužitelj odabire signal prema najnovijem prihvatljivom zapisu i odbacuje izričito pogrešan identifikator. Zadržana je produkcijska Analiza trčanja. Uključeni su vlasnički testovi Hill Score R2 i Running Economy.

Poslije restarta obje adrese poslužuju 190/190 datoteka. Sačuvani su svi raniji resursi osim zamijenjene ulazne stranice. OpenAPI je jednak, SQLite 21 i svih 53 tablica nepromijenjeni tijekom aktivacije. Provjereni su integritet i strani ključevi.

Stvarni profil i detalji ECG-a u aktivnom API-ju odgovaraju privatnoj referenci. Odabir, graf i povratak iz Laboratorija prošli su u šest kombinacija preglednika i širina sa stvarnim profilom i ECG detaljima. Ostali API odgovori u toj provjeri bili su simulirani. Dodatnih šest provjera svih 15 navigacijskih stavki, glavnih kartica i VO₂ Maxa na aktivnom sučelju koristi simulirane podatke.

## Ograničenja

[Rezultati](verification.json) uključuju 36 neuspješnih Chromium scenarija koji padaju i na prethodnoj osnovi. To obuhvaća starije provjere Pregleda i pozicioniranje opreme na mobitelu. Dvije WebKit simulacije za kalendar i ECG padaju uz uključen service worker. Izolirana ponavljanja prošla su 12/12. Zasebna privatna proba sa stvarnim zapisima i aktivnim service workerom prošla je 36/36. Fizički uređaji nisu provjereni.

[Manifest](release-manifest.json) razlikuje Git izvore s LF završecima i tri izvorna ulaza s različitim završecima redaka u lokalnom sources.zip. Tekst je isti. Izgradnje iz dodatnih radnih mapa dale su međusobno jednak rezultat uz drukčije generirane resurse u odnosu na izvornu probu. Aktiviran je izvorni provjereni frontend.zip. Lokalni dodatak Prehrane ostaje izvan Gita.

## Povrat

Lokalni direktorij `backups/GPS-20261217-training-load-v31-01` sadrži previous-source.zip, previous-frontend.zip, previous-index.html, prethodni manifest, lokalni dodatak i provjereni restart.ps1. Prije posebno odobrenog povrata provjeriti aktivno izdanje, novije promjene i otiske paketa. Vratiti samo zahvaćene izvore obrnutim commitom implementacije, sačuvati lokalni dodatak, provjeriti ranije resurse prema prethodnom manifestu, atomski vratiti prethodni index.html i pokrenuti restart.ps1 s argumentom Restart iz glavne kopije. Provjeriti obje adrese, zdravlje API-ja i stari manifest. Nema povrata baze ni prepisivanja Git povijesti.

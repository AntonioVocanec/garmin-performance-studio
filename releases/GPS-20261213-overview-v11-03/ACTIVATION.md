# GPS-20261213-overview-v11-03 · Pregled V1.1

Aktivirano 13. prosinca 2026. Izvor `66267eb1c10e4aaa9db3980be1005788f11faf65`, prethodno izdanje `GPS-20261213-run-patterns-01`.

- Isključeni su stari ulazi, obrasci, analize i moduli. Izvorni kod je zadržan. V1.2 A+B+C ostaje odvojen od aplikacije.
- Svelte je prošao bez upozorenja. Izgradnja je uspješna uz upozorenje o veličini paketa. Prošlo je 54 ciljane provjere u Chromiumu i 27 u WebKitu. Povijesni testovi starih prikaza nisu dio ove provjere.
- Nakon ponovnog pokretanja provjeren je Windows zadatak, lokalni poslužitelj i privatni HTTPS. Na svakoj su adresi provjerene 164 aktivne datoteke i 39 dodatnih resursa prethodne inačice. Obje ranije otvorene kartice uspješno su učitale odgođeni modul i novi prikaz.
- Sve 52 tablice ostale su nepromijenjene. SQLite 21, integritet i strani ključevi uredni. Nema nestalih ključeva.
- Pregled je provjeren u 20 koraka lokalno i 19 preko privatne adrese, od 320 do 1.440 px. Izostali su probni korisnički upisi i pogreške API-ja, skripti i statičkih datoteka. Mobilni prikaz je emuliran.

[Manifest](release-manifest.json) · [Rezultati](verification.json)

## Povrat

Ako je ovo i dalje posljednje izdanje, provjeriti privatne sigurnosne kopije i lokalne izmjene. Pri potrebnom povratu iz produkcijskog korijena pokrenuti `py -3.14 -B backups/GPS-20261213-overview-v11-03/deploy.py rollback`. Skripta vraća prethodnu ulaznu stranicu i provjerava obje adrese. Aktivna baza ostaje sačuvana. Git potom uskladiti pregledanim commitom.

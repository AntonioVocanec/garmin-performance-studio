# Pregled V1.1 · GPS-20261213-overview-v11-02

Aktivirano 13. prosinca 2026. u 11:56:53 po vremenu Zagreba. Kod `9ef716a6c8856d5c1b77f9116c1ed5fea6d316ec` nadograđuje [prethodno izdanje](../GPS-20261213-run-repeats-01/ACTIVATION.md) s grane master na `1120aac`.

## Isporuka i provjera

- Povećano je središte prstena za Garmin Estimated Sweat Loss. Oznaka ≥ pripada nepotpunom zbroju. Starost izvora prikazuje se odvojeno. [Tehnička dokumentacija](../../PREGLED_V1.md) · [Revizija](../../PREGLED_V1_REVIZIJA.md)
- Nakon usklađivanja s produkcijskim kodom prošlo je 549 Python testova, 84 provjere Pregleda u Chromiumu, provjera Sveltea i izgradnja uz postojeće upozorenje o velikim paketima.
- Provjeren je Windows zadatak i ponovno pokrenut poslužitelj. Na lokalnoj adresi i privatnom HTTPS-u provjerene su kontrolne sume 164 aktivne datoteke i 40 dodatnih resursa prethodne inačice. Obje prethodno otvorene kartice uspješno su učitale odgođeni modul i novi prikaz.
- Pri aktivaciji sve 52 tablice ostale su nepromijenjene. SQLite 21, provjera integriteta i stranih ključeva uredna. Nema nestalih ključeva.
- Korisnička provjera obuhvatila je 20 koraka lokalno i 19 preko privatne adrese uz emulaciju mobilnog prikaza. Obuhvaćeni su zbroj procjena iz dnevnog odgovora, prikaz u središtu, otvaranje detalja i širine od 320 do 1.440 px. Nisu poslani probni korisnički zapisi.

[Manifest](release-manifest.json) · [Rezultati](verification.json)

## Povrat

Privatne sigurnosne kopije prethodne inačice, izvora i baze čuvaju se u produkcijskom direktoriju izdanja. Ako je ovo i dalje posljednje izdanje, provjeriti kopije i lokalne izmjene. Pri potrebnom povratu iz produkcijskog korijena pokrenuti `py -3.14 -B backups/GPS-20261213-overview-v11-02/deploy.py rollback`. Skripta vraća prethodnu ulaznu stranicu i poslužiteljske module te provjerava obje adrese. Aktivna baza ostaje sačuvana. Git potom uskladiti pregledanim commitom.

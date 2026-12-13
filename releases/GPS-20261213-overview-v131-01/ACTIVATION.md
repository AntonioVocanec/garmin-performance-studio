# GPS-20261213-overview-v131-01 · Pregled V1.3.1

Aktivirano 13. prosinca 2026. na temelju commita `2935a5a215e6c16683c1b8fadf2b97b7ec98db1e`. Prethodno izdanje `GPS-20261213-usda-carbs-01`, izvor `4ad29f433ec73efa0f641e84198ef7443d6d0d8d`. Sačuvane su izmjene Analize trčanja, Prehrane i postojeća produkcijska komponenta NutritionRecoveryComparison.

- A1–A4 obuhvaćaju pokrivenost procjena znojenja, usporedbe Body Batteryja, radne dionice iz postojeće analize te pouzdanost osobnih raspona. [Funkcionalna referenca](../../PREGLED_V1.md)
- Provjera Sveltea prošla je bez pogrešaka i upozorenja. Izgradnja je uspješna uz upozorenje o veličini izlaznih paketa. Prošlo je 70 ciljanih Python testova, 65 u Chromiumu te po 11 iz skupine V1.3 i V1.3.1 u Firefoxu i WebKitu.
- Nakon ponovnog pokretanja aplikacije provjerene su lokalna i privatna adresa, na svakoj 164 aktivne datoteke i 40 dodatnih resursa prethodne inačice. Obje ranije otvorene kartice uspješno su učitale odgođeni modul i novi prikaz nakon osvježavanja. [Korisnička revizija](../../PREGLED_V1_REVIZIJA.md)
- Sigurnosna kopija za aktivaciju izrađena je nakon ciljane dopune arhive iz Garminova izvora. Neposredno nakon aktivacije sve su se 52 tablice podudarale s kopijom. Nakon korisničke revizije u sedam tablica razlikovale su se samo vremenske oznake `fetched_at`, `attempted_at` i `last_seen`. Provjeren je integritet SQLitea, verzija sheme 21 i strani ključevi. Nema nestalih ključeva.

[Manifest](release-manifest.json) · [Rezultati](verification.json)

## Povrat

Ako je ovo i dalje posljednje izdanje, provjeriti privatne sigurnosne kopije i lokalne izmjene. Pri potrebnom povratu iz produkcijskog korijena pokrenuti `py -3.14 -B backups/GPS-20261213-overview-v131-01/deploy.py rollback`. Skripta vraća prethodnu aplikaciju i čuva aktivnu bazu. Git potom uskladiti pregledanim commitom.

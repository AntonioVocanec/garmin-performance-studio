# Dnevni kalorijski cilj

Izdanje **GPS-20261212-energy-label-01** koristi aplikacijski commit `da5a3f740061a6afbbe18e3019994ae584466344`. Prethodno aktivno izdanje bilo je [GPS-20261212-training-fuel-01](../GPS-20261212-training-fuel-01/ACTIVATION.md).

[Manifest i SHA-256](release-manifest.json) · [Rezultati provjera](verification.json)

U Prehrana → Moj dan → Energija naslov trećeg prstena prati predznak razlike između evidentiranog unosa i dnevnog cilja. Ispod cilja piše **Deficit**, iznad cilja **Suficit**, a za točno ostvaren cilj **Na cilju**. Bez usporedivih podataka prikazuje se **Razlika** i crtica. Prikaz u legendi i detaljima slijedi isti podatak. Izračun dnevnog cilja i bilanca potrošnje u Trendovima ostaju nepromijenjeni.

- Završni build i provjera tipova prošli su uredno. Ciljani paketi za energiju i dnevnu karticu prošli su u Chromiumu i Firefoxu, svaki po 17 testova. Provjereni su i primjer 2.141 − 2.442 = −301 kcal, prelazak u suficit, ostvareni cilj i izostanak podatka.
- Na lokalnoj adresi (862 px) i Tailscaleu (390 px) provjereni su naslov i iznos prema stvarnom dnevniku, detalji i povratak s vitamina. Nije bilo upisa u Prehranu ni pogrešaka preglednika. Fizički uređaj ostaje OPEN.
- Na obje adrese potvrđeni su health i SHA-256 svih 159 datoteka te 31 resursa specifičnih za prethodno izdanje. Poslužitelj nije zahtijevao restart. Usporedba svih 49 tablica s kopijom prije aktivacije nije pokazala razlike. Integritet i strani ključevi su uredni.
- Za povrat provjeriti da je aktivno upravo ovo izdanje i iz korijena instalacije pokrenuti `py -3.14 backups/GPS-20261212-energy-label-01/deploy.py rollback`. Skripta vraća prethodni HTML, koristi sačuvane resurse i provjerava obje adrese. Povrat izvora evidentirati zasebnim Git revertom aplikacijskog commita. Bazu ne vraćati zbog izmjene prikaza.

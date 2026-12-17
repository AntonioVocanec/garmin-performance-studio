# Pregled · povezivanje Runna plana i Garmin aktivnosti

GPS-20261217-overview-plan-link-01 · DEPLOYED & VERIFIED · 2026-12-17T14:28:32+01:00

Prethodno izdanje `GPS-20261217-vo2-watch-01` na `52ebc616ed7b324aa1818b94f1ca0ce78b01c6c7`. Implementacija `8b00a7e047a480dc57f8813f21db1d865de4e51b`. SHA-256 [manifesta](release-manifest.json) je `60bb2fb91e6db8429dbe50f392fc171c24e9434b47df31263bd5c37b71cc1d93`.

## Ispravak

Prva dopuna cjelodnevnog termina kojemu su nedostajale upute i kilometraža mogla je zaustaviti automatsko povezivanje. Tjedni prikaz sada provjerava prethodnu verziju, identitet termina, vrijeme, poznata polja i ranije odluke. Dopuna ponovno prolazi postojeću provjeru pokrivenosti i jednoznačnog povezivanja. Stvarna promjena cilja, premještanje, ranije ručne odluke i poništenja ostaju zaštićeni. Nema prepisivanja revizija, ručnog povezivanja u bazi, promjene pragova ni migracije.

Preostali termini prikazuju kilometražu budućih i današnjih preostalih termina. Ranija nerazriješena veza ne skriva poznati budući raspored. Neriješene veze u preostalom rasporedu i nedostajući podaci i dalje mogu spriječiti pouzdan zbroj. Ukupni cilj obračunava se pojedinačno po treningu.

## Provjera

[Rezultati](verification.json) obuhvaćaju reprodukciju pogreške prije izmjene, 91 Python test Pregleda te 54 ciljane Playwright provjere. Nakon restarta obje produkcijske adrese daju jednake zbrojeve stvarnog tjedna. Aktivno sučelje potvrđeno je u Chromiumu, Firefoxu i WebKitu na 390 i 1366 px uz stvarni tjedan i simulirani ostatak prikaza. Prvi prolaz imao je jedan nepotpun odgovor VO₂ Maxa. Nakon čekanja dovršetka odgovora prošle su 24 provjere tjedna, VO₂ Maxa, Usporedbi i navigacije. Bez fizičkih uređaja i pune regresije. Osobni podaci ostaju izvan Gita.

## Povrat

Nakon zasebnog odobrenja potvrditi da je ovo posljednje izdanje. U backups/GPS-20261217-overview-plan-link-01 provjeriti otiske arhiva i skripti prema manifestu. Obrnutim commitom implementacije vratiti prethodne izvore uz očuvanje lokalnog dodatka Prehrane. Pokrenuti restore-index.py za provjeru prijašnjih resursa i atomsku obnovu ulazne stranice, zatim restart.ps1 s argumentom Restart. Provjeriti obje adrese, kalendar i evidentirati povrat. Baza se ne vraća.

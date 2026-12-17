# VO₂ Max · Garminov prikaz na satu

GPS-20261217-vo2-watch-01 · DEPLOYED & VERIFIED · 2026-12-17T14:18:46+01:00

Prethodno izdanje `GPS-20261217-run-wind-local-01` na `42041c2286d338f2b9311b595721056ff4a71e71`. Implementacija `b54c2e8b33e50de383612cd611d87f7ef1b7ebc4`. Otisak [manifesta](release-manifest.json) je `1589cbc50f6f0499f4429ec16826eda0db022e922f13638f7e0651c7efe6723e`.

Pregled, Forma i naslov VO₂ Max koriste Garminovu cjelobrojnu procjenu iz istog valjanog zapisa kao precizna vrijednost. Kada cijeli broj nedostaje, zadržava se prikaz na jednu decimalu. Graf, povijest i promjene ostaju precizni. Bez novog dohvata, rute ili migracije.

Izvorni VO2_WATCH.patch SHA-256 `7b6cd34a9d4b6a433e8474abd833db4c3b36b465060f229c79514605916b7916`. U integraciji je prilagođena samo priprema novog testa. Početno su tri preglednika čekala zatvorenu grupu Mjerenja. Test koristi postojeću postavku otvorenih odjeljaka. [Rezultati](verification.json) obuhvaćaju četiri Python testa, provjeru tipova i konačnih 45 ciljanih Playwright provjera.

Poslije restarta osvježeni odgovor i običan odgovor potvrdili su isti broj sa sata uz očuvanu preciznu povijest. Produkcijsko sučelje provjereno je u Chromiumu, Firefoxu i WebKitu na 390 i 1366 px uz stvarni VO₂ Max i simulirani ostatak nadzorne ploče. Provjereni su i stvarni par u Usporedbama, lokalni vjetar nakon restarta te navigacija svih 15 alata. Bez fizičkog uređaja i pune regresije. Osobni podaci ostaju izvan Gita.

## Povrat

Nakon zasebnog odobrenja potvrditi da je ovo posljednje izdanje. U backups/GPS-20261217-vo2-watch-01 provjeriti otiske arhiva i skripti prema manifestu. Obrnutim commitom implementacije vratiti prethodne izvore uz očuvanje lokalnog dodatka Prehrane. Pokrenuti restore-index.py za provjeru prijašnjih resursa i atomsku obnovu ulazne stranice, zatim restart.ps1 s argumentom Restart. Provjeriti obje adrese, osvježiti nadzornu ploču i evidentirati povrat. Baza se ne vraća.

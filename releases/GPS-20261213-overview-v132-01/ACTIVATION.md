# Aktivacija Pregleda V1.3.2

**GPS-20261213-overview-v132-01** · 13. prosinca 2026. · lokalna i privatna HTTPS adresa

[Manifest](release-manifest.json) · [Rezultati](verification.json) · [Korisnička revizija](../../PREGLED_V1_REVIZIJA.md)

- Izvorni commit `9fe2a2720d2a4b4134e13b1c1c8269e1a7b94569`. Prethodno aktivno izdanje `GPS-20261213-food-label-01` na `6438677921ae68c036aad726bd84b544205d31b0`. Zadržane su promjene Prehrane.
- `pnpm check` prošao je bez grešaka i upozorenja. Produkcijska izgradnja je uspješna uz upozorenje o veličini paketa. Prošla su 183 testa (75 Python, 72 Chromium, 18 Firefox i 18 WebKit).
- Nakon ponovnog pokretanja poslužitelja na obje su adrese provjereni zdravlje servisa, 164 aktivne datoteke i 40 datoteka prethodnog izdanja. U oba testa ranije otvorenih kartica sa simuliranim API-jem prethodni prikaz ostao je upotrebljiv, a osvježavanje je učitalo novi.
- U produkciji je prošlo 45 korisničkih koraka i dodatna provjera dvaju emuliranih mobilnih profila. Za fizičke uređaje, čitače zaslona i sedam dana uživo vidi [otvorene provjere](../../PREGLED_V1_TODO.md).
- SQLite shema ostala je na verziji 21. Integritet je uredan i nema izgubljenih ključeva ni povreda stranih ključeva. Dopuna je potvrdila osam prethodno neuspjelih dohvata bez promjena mjerenja. Sigurnosna kopija, zapisi provjera s privatnim podacima i skripta povrata ostaju lokalno.

## Povrat prethodnog izdanja

Prije povrata provjeriti da je ovo još zadnje aktivno izdanje, pregledati lokalne promjene i provjeriti sigurnosnu kopiju. U korijenu produkcijskog repozitorija pokrenuti

```powershell
py -3.14 -B backups/GPS-20261213-overview-v132-01/deploy.py rollback
```

Skripta zadržava aktivnu bazu. Ponovno provjeriti obje adrese i stanje servisa. Povrat izvornog koda uskladiti zasebnim pregledanim Git commitom.

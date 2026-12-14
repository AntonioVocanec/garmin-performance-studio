# Aktivacija Pregleda V1.3.3.1

**GPS-20261214-overview-v1331-01** · 14. prosinca 2026.

[Manifest](release-manifest.json) · [Rezultati](verification.json) · [Korisnička revizija](../../PREGLED_V1_REVIZIJA.md)

Izvor `0c372fae9d218c54d7fddd02ed164b305804f364` nad `fe8757c4ea5c7d2227aefa0cbbc91d595f9b5db0`. Prethodno aktivno izdanje `GPS-20261214-overview-v133-01`. Zadržane su i produkcijske dorade Prehrane.

- Prošli su `pnpm check` i izgradnja, 88 Python testova Pregleda, 22 testa analitike, 49 dodatnih testova, 77 provjera u Chromiumu i po 23 u Firefoxu i WebKitu. Ostaju upozorenja o veličini paketa i o testnoj ovisnosti Starlette.
- Lokalna i privatna HTTPS adresa provjerene su poslije pokretanja servisa i ponovno nakon revizije. Na svakoj su potvrđene 164 aktivne datoteke i 39 datoteka prethodnog izdanja. Ranije otvorene kartice s kontroliranim API odgovorima nastavile su raditi i nakon osvježavanja učitale novo izdanje.
- Prošlo je 55 korisničkih koraka, provjera 90 dana na obje adrese, mobilne emulacije i provjera pristupačnosti. [Preostale provjere](../../PREGLED_V1_TODO.md) uključuju fizičke uređaje i završetak sedmodnevnog korištenja.
- SQLite v21, 52 tablice, integritet uredan, bez promjena sheme, izgubljenih ključeva ili kršenja stranih ključeva. U odnosu na provjerenu sigurnosnu kopiju promijenila su se samo vremena dohvata i zadnje provjere u sedam tablica. Kopija i pojedinačni podaci ostaju privatni.

## Povrat prethodnog izdanja

Provjeriti da je ovo još zadnje aktivno izdanje, pregledati lokalne promjene i provjeriti sigurnosnu kopiju. U korijenu produkcijskog repozitorija pokrenuti

```powershell
py -3.14 -B backups/GPS-20261214-overview-v1331-01/deploy.py rollback
```

Skripta zadržava aktivnu bazu. Ponovno provjeriti obje adrese i stanje servisa. Povrat izvornog koda uskladiti zasebnim pregledanim Git commitom.

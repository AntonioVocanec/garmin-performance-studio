# Aktivacija Pregleda V1.3.3

**GPS-20261214-overview-v133-01** · 14. prosinca 2026.

[Manifest](release-manifest.json) · [Rezultati](verification.json) · [Korisnička revizija](../../PREGLED_V1_REVIZIJA.md)

Izvor `0e30f4592a57d4f98656d29b17db1d4cdd2ad8a8` nad `b528e33777c438eac7292bb05103b867ab613362`. Prethodno aktivno izdanje `GPS-20261214-run-insight-01`. Zadržane su i produkcijske dorade Prehrane.

- Prošli su `pnpm check` i izgradnja, 81 Python test Pregleda, 22 testa analitike, 19 dodatnih testova, 76 provjera u Chromiumu, 22 u Firefoxu i 22 u WebKitu. Ostaju upozorenje o veličini paketa i upozorenje testne ovisnosti Starlette.
- Lokalna i privatna HTTPS adresa provjerene su nakon ponovnog pokretanja servisa i još jednom poslije korisničke revizije. Na svakoj su potvrđene 164 aktivne datoteke i 40 datoteka prethodnog izdanja. Ranije otvorene kartice s kontroliranim API odgovorima nastavile su raditi i nakon osvježavanja učitale novo izdanje.
- Prošla su 53 korisnička koraka te zasebne mobilne emulacije i provjera pristupačnosti. [Preostale provjere](../../PREGLED_V1_TODO.md) uključuju fizičke uređaje i završetak sedmodnevnog korištenja.
- SQLite v21, integritet uredan, bez promjena sheme i izgubljenih ključeva. Sigurnosna kopija i pojedinačni podaci ostaju privatni.

## Povrat prethodnog izdanja

Provjeriti da je ovo još zadnje aktivno izdanje, pregledati lokalne promjene i provjeriti sigurnosnu kopiju. U korijenu produkcijskog repozitorija pokrenuti

```powershell
py -3.14 -B backups/GPS-20261214-overview-v133-01/deploy.py rollback
```

Skripta zadržava aktivnu bazu. Ponovno provjeriti obje adrese i stanje servisa. Povrat izvornog koda uskladiti zasebnim pregledanim Git commitom.

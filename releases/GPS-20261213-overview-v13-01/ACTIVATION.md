# GPS-20261213-overview-v13-01 · Pregled V1.3 A+B+C+D

Aktivirano 13. prosinca 2026. Izvor `78e50b66ed44765be3a1a94d2229b5042fc2cc21`, prethodno izdanje `GPS-20261213-nutrition-quality-01`. Zadržana je zatečena produkcijska inačica komponente NutritionRecoveryComparison. U izdanju nema podataka offline demonstracije.

- Prošle su provjera Sveltea i izgradnja uz upozorenje o veličini izlaznih paketa. Prošlo je 67 Python testova Pregleda te 60 ciljanih testova u Chromiumu. Svih šest testova V1.3 prošlo je i u Firefoxu i u WebKitu.
- Nakon provjere sigurnosne kopije i ponovnog pokretanja Windows zadatka na svakoj su adresi provjerene 164 aktivne datoteke i 40 resursa potrebnih prethodnoj inačici. Provjera je ponovljena nakon korisničke revizije. Prošle su provjere oba ranije otvorena prozora.
- Prošlo je 39 produkcijskih koraka bez probnih korisničkih upisa. [Opseg i ograničenja provjere](../../PREGLED_V1_REVIZIJA.md)
- SQLite shema 21 ostala je ista. Integritet i strani ključevi su uredni. Neposredno nakon aktivacije sve 52 tablice bile su jednake sigurnosnoj kopiji. Nakon čitanja podataka 45 ih je ostalo nepromijenjeno. U preostalih sedam usporedba po ključevima pokazala je razlike samo u stupcima `fetched_at`, `attempted_at` i `last_seen`. Brojevi redaka i ključevi ostali su isti.

[Manifest](release-manifest.json) · [Rezultati](verification.json) · [Funkcionalna referenca](../../PREGLED_V1.md)

## Povrat

Ako je ovo i dalje posljednje izdanje, provjeriti privatne sigurnosne kopije i lokalne izmjene. Pri potrebnom povratu iz produkcijskog korijena pokrenuti `py -3.14 -B backups/GPS-20261213-overview-v13-01/deploy.py rollback`. Skripta vraća prethodnu aplikaciju i zadržava aktivnu bazu. Git potom uskladiti pregledanim commitom.

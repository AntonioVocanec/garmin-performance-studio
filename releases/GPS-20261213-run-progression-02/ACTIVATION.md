# GPS-20261213-run-progression-02

**Analiza trčanja** aktivirana je 13. prosinca 2026. iz commita `d4e466c`. Prethodno izdanje bilo je `GPS-20261213-stock-tabs-01`.

## Promjene

- Namjena trčanja prepoznaje se iz plana uz provjeru datuma i udaljenosti. Moguće je potvrditi vlastiti odabir za jednu aktivnost i vratiti automatski odabir. Upute temeljene na vremenu ne pretvaraju se u izmišljene kilometre.
- Tijek trčanja uspoređuje tempo, puls, uspon i na zahtjev vjetar na istim datumima po kilometrima ili planiranim blokovima. Upozorava na sukobe namjene i prikazuje ograničenja pokrivenosti. Za izdvajanje usporavanja provjerava i tempo u kretanju.
- Istraživanje i praćenje prihvaćaju iste granice dionice i filtre trase i profila. Za automatsku provjeru potrebna je privola. Dodatne skupine trčanja učitavaju se na zahtjev.

## Provjera

Prošli su svi Python testovi (485), provjera Sveltea bez pogrešaka i upozorenja te produkcijska izgradnja. Prošlo je 67 odabranih scenarija u Chromiumu i po 43 u Firefoxu i WebKitu. Sedam scenarija WebKita prošlo je u zasebnom ponavljanju nakon neuspjeha pri paralelnom izvođenju. Nakon uključivanja izdanja za makronutrijente ponovljeni su svi Python testovi, provjera Sveltea, izgradnja, 36 provjera u Chromiumu i 23 u WebKitu. Nakon zadnje dorade mobilnih Zaliha prošle su nova izgradnja, provjera Sveltea i svih 38 ciljanih scenarija u Chromiumu. Jedan test recepta zbrojio je dva prethodno dodana obroka na istoj testnoj bazi. Oba testa makronutrijenata prošla su na svježoj izdvojenoj bazi. Nakon aktivacije prošlo je pet provjera na stvarnim trčanjima u izdvojenom pregledniku bez spremanja na poslužitelj. Prikaz je provjeren emulacijom širina od 320 do 1.366 px. Fizički uređaji nisu testirani.

Obje postojeće adrese poslužuju svih 163 provjerenih datoteka. Poslužitelj je ponovno pokrenut. Broj API putanja povećan je sa 130 na 133. SQLite shema nije se mijenjala. Provjere baze i stranih ključeva prošle su prije i nakon aktivacije.

## Povrat na prethodno izdanje

Provjeri da je ovo izdanje aktivno i pregledaj lokalne izmjene. Iz korijena projekta pokreni `py -3.14 backups/GPS-20261213-run-progression-02/deliver.py rollback`. Skripta vraća prethodnu ulaznu stranicu i prethodne verzije sedam izmijenjenih modula poslužitelja te ponovo pokreće aplikaciju. Tri dodana modula ostaju izvan aktivnih ruta. Privatne datoteke postavki ostaju na disku. Prethodna verzija nema podršku za pitanja o pojedinim dionicama. Sačuvaj postavke prije uređivanja u starijoj verziji. Povrat izvora u Gitu zahtijeva zaseban pregled i commit.

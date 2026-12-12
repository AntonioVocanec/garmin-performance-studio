# Vitamini i minerali u dnevnom unosu

Izdanje **GPS-20261212-micro-bars-01** koristi aplikacijski commit `fc8fb94f6901b4628f303cacea14d17d07bfce28`. Prethodno aktivno izdanje bilo je [GPS-20261212-energy-label-01](../GPS-20261212-energy-label-01/ACTIVATION.md).

[Manifest i SHA-256](release-manifest.json) · [Rezultati provjera](verification.json)

U Prehrana → Moj dan → Vitamini i minerali sažetak zadržava prvih osam postojećih stavki. Prikaz ih grupira po vrsti, s tirkiznim trakama za minerale i ljubičastim za vitamine. Dodir retka prikazuje doprinose hrane i dodataka. Vodoravni potez preko retka vraća na Energiju. „≥” označava najmanji poznati unos, a za vrlo male nepotpune količine piše „Poznato < 0,001” uz jedinicu. Bez usporedive reference prikazuje se crtica s objašnjenjem u detaljima. Izračun unosa, ciljevi i usporedivost oblika ostaju isti.

## Provjere

- Provjera tipova prošla je bez pogrešaka i upozorenja. Produkcijski build uspio je uz Viteovo upozorenje o veličini paketa. Backend testovi za prehranu i dodatke prošli su 121/121 i 16/16.
- Na završnom buildu prošla su 44 testa u Chromiumu i 44 u Firefoxu. Provjerene su širine 320, 360, 390, 430, 768, 862 i 1440 px, uključujući položaj traka i postotaka, proširenje, pomoć, tipkovnicu, povratak na Energiju te razliku stvarne nule, nepoznate količine i djelomičnog zapisa. Fizički uređaji ostaju OPEN.
- Lokalno na 862 px i preko Tailscalea na 390 px potvrđeni su health, HTML i SHA-256 svih 159 datoteka po adresi te 32 resursa specifična za prethodno izdanje. Provjereni su sažetak od osam i puni prikaz od 22 retka, šest iznosa i postotaka prema dnevniku, izvori bakra i cinka, pomoć te povratak na Energiju. U tabu otvorenom prije aktivacije ostali su otvoreni detalji i učitali su se Trendovi. Nije bilo pogrešaka preglednika ni upisa u Prehranu.
- Kopija i aktivna baza prošle su provjere integriteta i stranih ključeva. Od 49 tablica 46 je bilo nepromijenjeno. U preostale tri promijenile su se samo oznake vremena sinkronizacije `last_seen`, `fetched_at` i `attempted_at`. Brojevi redaka i ključevi ostali su očuvani. Nije bilo migracije ni restarta.

## Povrat

Kopija baze je u `backups/GPS-20261212-micro-bars-01/before.sqlite3`. Ista mapa sadrži prethodni izvor, lokalnu dopunu izvora, manifest, frontend i patch. Za povrat provjeriti da je aktivno upravo ovo izdanje pa iz korijena instalacije pokrenuti `py -3.14 backups/GPS-20261212-micro-bars-01/deploy.py rollback`. Skripta vraća prethodni HTML uz sačuvane resurse i provjerava obje adrese. Povrat izvora evidentirati s `git revert fc8fb94f6901b4628f303cacea14d17d07bfce28`. Za povrat prikaza zadržati aktivnu bazu i sve naknadne unose.

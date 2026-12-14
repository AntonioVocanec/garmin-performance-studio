# Nutrition Data Quality V4

**GPS-20261214-nutrition-quality-v4-01** · 14. prosinca 2026. · [Manifest](release-manifest.json) · [Provjera](verification.json)

Izvor aplikacije `b9b5c9518eff8ee9ed2c70fd3c0dd319fbc2b29b` uključuje GPS-20261214-run-baseline-02 na polazištu `b14da3c41110e819cf7dd8188d9f11159a8aa472`. Lokalna komponenta NutritionRecoveryComparison.svelte ostaje izvan Gita. Njezin kontrolni zbroj u QA i produkciji odgovara prethodnom manifestu.

## Prehrana → Zalihe → Katalog

- Pregled kvalitete na zahtjev broji evidentirane unose u 30 kalendarskih dana do danas. Uključuje sastojke recepata i porcija, jednom po unosu, bez poništenih zapisa. Učestalost određuje redoslijed unutar odabranog filtra.
- Podrijetlo pojedinih vrijednosti razlikuje deklaraciju i procjene. Za starije zapise bez povijesti pojedinih polja prikazan je izvor zapisa.
- Usporedba generičke namirnice na 100 g provjerava USDA identitet i način pripreme preko pregledanih parova ili istovjetnog opisa, definiciju UH te razlike vode (do 3 g), masti (1 g), proteina i UH (po 2 g). To su konzervativni filtri aplikacije. Brendirane deklaracije, postojeći iznosi uključujući nulu i već povezane procjene ostaju zaštićeni.
- Prihvaćanje provjerene dopune vlakana, vitamina ili minerala i njezino uklanjanje stvaraju novu verziju. Pregled vrijedi do 15 minuta i zahtijeva nepromijenjenu verziju. Raniji obroci i spremljeni recepti zadržavaju svoje podatke.

## Provjera i povrat

- U QA su prošli pnpm check, pnpm build, 652 Python testa te ciljani preglednički scenariji (110 Chromium, 44 Firefox). Fizički uređaji ostaju OPEN.
- Lokalno i preko Tailscalea provjereni su health, 164 datoteka po adresi, još 40 resursa prethodne verzije, 141 API putanja, dnevnik, odabir fotografije, trendovi, katalog, uređivanje i pregled stvarne USDA dopune. Nema slanja obrazaca ni prihvaćanja prijedloga u produkciji. Ranije otvorena kartica zadržala je upit i učitala odgođeni modul.
- Kopija i aktivna baza prošle su provjeru integriteta i stranih ključeva. Pregledano je 52 tablica, 45 nepromijenjenih, bez gubitka ključeva. Nema migracije.
- Privatna kopija i resursi nalaze se u `backups/GPS-20261214-nutrition-quality-v4-01/`. Za izravan povrat iz ovog izdanja pokrenuti `py -3.14 -B backups/GPS-20261214-nutrition-quality-v4-01/deliver.py rollback` iz korijena produkcije. Vraća prethodni HTML i učitane Python module, ponovno pokreće poslužitelj i provjerava obje adrese. Nakon provjere uskladiti Git zasebnim povratnim commitom. Baza i dodatni hashed resursi ostaju sačuvani.

# Nutrition Intelligence

**GPS-20261214-nutrition-intelligence-01** · 14. prosinca 2026. · [Manifest](release-manifest.json) · [Provjera](verification.json)

Izvor aplikacije `ea259bfb57ef3d8ceed9a1ab3356fbdf51313050` uključuje GPS-20261214-nutrition-quality-v4-01 na polazištu `bc99ed6974325aa4894b88e981fb5f88fd9212ca`. Lokalna komponenta NutritionRecoveryComparison.svelte ostaje izvan Gita. Njezin kontrolni zbroj u QA i produkciji odgovara prethodnom manifestu.

## Prehrana → Trendovi → Nutrition Intelligence

Alat se otvara i poveznicom iz Mojeg dana ili izravno preko #nutrition-intelligence. Koristi trenutne spremljene recepte, sastojke i zalihe. Postojeća zamjena cijelog obroka i novi alat dijele učitavanje recepata. Nema dodatnog poziva AI-ju pri simulaciji.

- Prijedlog porcije minimizira zbroj relativnih odstupanja za usporedive ciljeve. Težina za energiju je 2, za odabrani nutrijent 5, za ostale 1. Za vlakna se računa preostali manjak. To su postavke usporedbe u aplikaciji. Ciljevi ostaju nepromijenjeni.
- Automatski način uspoređuje 12 porcija od 0,25 do 3. Kod izjednačenja prednost ima količina bliža jednoj porciji. Ako nema poboljšanja ili nedostaje odabrani cilj ili podatak, prikazuje se razlog. Moguć je ručni odabir. Prioritet vremena ili zaliha mijenja poredak recepata.
- Simulacija zamjene izostavlja samo odabrani unos. Za stvarne izmjene korisnik otvara dnevnik. Pri dodavanju se recept, verzija i količina prenose u obrazac na potvrdu. Tek spremanje mijenja dnevnik i zalihe.
- Usporedba za prethodnih 7, 28 i 90 dana koristi potvrđene dnevnike s dostupnim ciljem i usporedivim podatkom. Prikazuje doprinos obroka, dane najbliže cilju i promjenu prosjeka kad se izostavi jedan datum. Dani s nepotpunom pokrivenošću aktivnosti bez treninga odvajaju se od potvrđenih dana bez aktivnosti. Sauna sama ne računa se kao trening.

## Provjera i povrat

- U QA su prošli pnpm check, pnpm build, 654 Python testa te ciljani preglednički scenariji (85 Chromium, 19 Firefox). Fizički uređaji ostaju OPEN.
- Lokalno i preko Tailscalea provjereni su health, 164 datoteka po adresi, još 40 resursa prethodne verzije, 141 API putanja, podudarnost s popisom spremljenih recepata, sva tri razdoblja, prioriteti, odabir porcije, prijenos pola porcije do potvrde, dnevnik, trendovi, katalog i otvaranje uređivanja deklaracije. Nema slanja obrazaca ni prihvaćanja prijedloga u produkciji. Ranije otvorena kartica zadržala je upit i učitala odgođeni modul.
- Kopija i aktivna baza prošle su provjeru integriteta i stranih ključeva. Pregledano je 52 tablica, 45 nepromijenjenih, bez gubitka ključeva. Promjene se odnose na plan, zdravlje i pokrivenost aktivnosti. Prehrambene tablice ostale su nepromijenjene. Nema migracije.
- Privatna kopija i resursi nalaze se u `backups/GPS-20261214-nutrition-intelligence-01/`. Za izravan povrat iz ovog izdanja pokrenuti `py -3.14 -B backups/GPS-20261214-nutrition-intelligence-01/deliver.py rollback` iz korijena produkcije. Vraća prethodni HTML i učitane Python module, ponovno pokreće poslužitelj i provjerava obje adrese. Nakon provjere uskladiti Git zasebnim povratnim commitom. Baza i dodatni hashed resursi ostaju sačuvani.

# Prehrana · Pregled tijekom uređivanja unosa

**GPS-20261215-meal-preview-02** · 15. prosinca 2026. · [Manifest](release-manifest.json) · [Provjera](verification.json)

Izvor aplikacije `caff9637b9fec9c73bb67907cb7d9b0e686b8957` nastavlja se na `cb9ea44bd90abc99d6618c4202827143a32f3e05` (GPS-20261215-run-execution-01). Lokalna komponenta NutritionRecoveryComparison.svelte provjerena je prema prethodnom manifestu i ostala je izvan Gita.

U izborniku Detalji unosa svaka promjena valjane količine odmah preračunava energiju, makronutrijente i dostupne mikronutrijente. Osnova je izvorni sastav unosa pomnožen omjerom nove i izvorne količine. Oznake procjena i djelomičnih podataka ostaju vidljive. Prazna ili nevaljana količina skriva iznose. Prethodna poruka o pogrešci nestaje pri novom unosu. Promjene se primjenjuju postojećom potvrdom spremanja. Nema promjena API-ja, sheme ili transakcija.

## Provjera

- Prošli su pnpm check, pnpm build, 676 Python testova te ciljani scenariji završnog builda (54 Chromium, 23 Firefox). Testove postavki obroka izdvojili smo u posebnu bazu. Nakon sukoba paralelnih testova profila ponovili smo 23 scenarija u Chromiumu redom. U zbroj su uključeni jednom. Puni paket preglednika i fizički telefoni nisu provjereni.
- Neovisna sedmodnevna simulacija u izdvojenoj bazi (3060 pojedinačnih provjera) usporedila je pregled sa stvarnim spremanjem, odustajanjem i provjerom drugih datuma.
- Lokalno i preko Tailscalea provjereni su health, 168 datoteka po adresi, još 41 resurs prethodne verzije i skup od 148 API putanja. Testovi produkcije koriste izravnu poveznicu i donju navigaciju nakon učitavanja dnevnika. Pregled namirnice i recepta, odustajanje i ponovno otvaranje prošli su bez slanja obrazaca. Kartica prethodne verzije zadržala je upit i učitala odgođeni modul.
- Kopija i aktivna baza prošle su provjere integriteta i stranih ključeva. Provjerili smo 52 tablice. Njih 49 ostalo je nepromijenjeno. Nema izgubljenih ključeva. Sve prehrambene tablice ostale su nepromijenjene.

## Povrat

Resursi prethodne verzije i sigurnosna kopija nalaze se u `backups/GPS-20261215-meal-preview-02/`. Za izravan povrat iz ovog izdanja iz korijena produkcije pokreni `py -3.14 -B backups/GPS-20261215-meal-preview-02/deliver.py rollback`. Skripta vraća prethodnu ulaznu stranicu i provjerava resurse na obje adrese. Uskladi Git zasebnim povratnim commitom. Baza i dodatni resursi otvorenih kartica ostaju sačuvani.

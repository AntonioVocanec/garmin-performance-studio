# GPS-20261211-supplement-quick-review-01

AI provjera deklaracije koristi isti indikator napretka kao spremanje recepta. Model prima uputu da očita aktivne sastojke iz tablice i izostavi Other Ingredients. Nacrt zadržava samo retke s imenom, količinom i jedinicom. mcg, µg i μg normaliziraju se u postojeću jedinicu ug uz istu količinu. Izbornik prikazuje µg (mcg).

Završni build prošao je 13 backend testova i po 6 ciljanih Chromium i Firefox scenarija. U prvom Firefox prolazu otkazivanje kamere povremeno nije zatvorilo pregled. Ponovljeni paket prošao je na istom buildu. Produkcijski pregled s testnim AI odgovorom prošao je na obje adrese bez probnih upisa ili slanja fotografija OpenAI-ju. Poslužitelj je ponovno pokrenut. Na obje adrese provjereno je 108 resursa, a baza je prošla provjere integriteta i stranih ključeva. U odnosu na kopiju 47 tablica bilo je jednako. Tablica AI zahtjeva imala je jedan dodatni red i nijedan raniji ključ nije nedostajao.

Kopija baze, prethodni frontend i izvor su u backups/GPS-20261211-supplement-quick-review-01. Za povrat pokrenuti spremljeni restart.ps1 -Rollback. Postupak vraća prethodni Python modul i ulazni HTML, zadržava stare hashirane resurse i ponovno pokreće servis s aktualnom bazom.

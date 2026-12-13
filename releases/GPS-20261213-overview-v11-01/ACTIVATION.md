# Pregled V1.1 · GPS-20261213-overview-v11-01

Aktivirano 13. prosinca 2026. Provjera završena u 11:27:48 po vremenu Zagreba. Kod `bb3f4254b11f70909f5a4d88fd2e3b61a6cedc4f` nadograđuje [Analizu trčanja](../GPS-20261213-run-conclusion-01/ACTIVATION.md) s produkcijskog stanja `75064e1`. Prvi pokušaj pripreme V1.1 otkrio je promjenu poslužitelja prije prebacivanja. Kandidat je zatim usklađen s novom produkcijskom granom i ponovno izgrađen.

## Promjene i dokazi

- [Tehnička dokumentacija](../../PREGLED_V1.md) opisuje srednji prsten, procjenu po aktivnosti i obuhvat, sažetak izvedbe, vremena mjerenja i dohvata, kompaktni prikaz i testnu konfiguraciju. [Revizija](../../PREGLED_V1_REVIZIJA.md) i [zadaci](../../PREGLED_V1_TODO.md) opisuju koristi i ograničenja.
- Provjera Sveltea bez pogrešaka i upozorenja. Izgradnja je uspješna uz upozorenje za ECharts. Nakon usklađivanja s Analizom trčanja prošlo je 536 Python testova i 68 ciljanih Chromium provjera. Dodatne provjere drugih pogona i širokog skupa opisane su u reviziji.
- Sačuvani su aplikacijski paketi, prethodni izvorni kod i SQLite sigurnosna kopija s provjerenom kontrolnom sumom. Provjeren je Windows zadatak i ponovno pokrenut poslužitelj. Svaka adresa vratila je očekivane kontrolne sume za 164 trenutačne datoteke i 40 dodatnih resursa prethodne inačice. Sačuvano je 3 778 ranijih datoteka s oznakom sadržaja. Obje prethodno otvorene kartice uspješno su učitale odgođeni modul i novi prikaz.
- Pri aktivaciji svih 52 tablica bilo je bez promjena. Verzija sheme je 21. Integritet, strani ključevi i usporedba ključeva prošli su bez nepravilnosti.
- U korisničkoj provjeri prošlo je 25 lokalnih koraka i 24 preko privatnog HTTPS-a. Provjereni su izvorna procjena znojenja, obuhvat i dnevni zbroj. Mobilni prikaz je emuliran. Nisu spremljeni probni korisnički zapisi.

[Manifest](release-manifest.json) · [Rezultati](verification.json)

## Povrat

Klasični raspored dostupan je preko `/?pregled=klasicni`. Za povrat cijele aplikacije provjeriti da je ovo i dalje posljednje izdanje, da lokalne datoteke nisu mijenjane te da su sigurnosne kopije i raniji resursi dostupni. Samo pri potrebnom povratu iz produkcijskog korijena pokrenuti `py -3.14 -B backups/GPS-20261213-overview-v11-01/deploy.py rollback`. Skripta provjerava inačicu, vraća ulaznu stranicu i prethodno postojeće izmijenjene poslužiteljske module te provjerava zadatak i obje adrese. Nov modul može ostati neaktivan. Aktivna baza ostaje sačuvana. Git zatim uskladiti zasebnim pregledanim commitom.

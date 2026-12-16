# Hill Score V2 u postojećem Trening & Load

**GPS-20261216-hill-score-v2-02 · DEPLOYED & VERIFIED**

Korisnik je u izvornom razgovoru izričito odobrio individualnu aktivaciju, provjeru i Git push. Izvor `238c907c9cc640fa30852d951ef97fcc4b34cf70` nastavlja se na `d69ee5cd33479b59dda84d474215f6e1158f8b78` nakon izdanja `GPS-20261216-nutrition-planner-v6-01`. [Manifest](release-manifest.json) bilježi izvore, ovisnosti i SHA-256 paketa, a [rezultati](verification.json) bilježe provjere.

Aktiviran je samo frontend Hill Scorea. Poveznica `#hill-score`, identifikatori panela i korijena te ograničenje izmjena na izvorni razgovor ostaju na snazi. Sučelje razdvaja mjerenje, kraj snimke i vrijeme preuzimanja. Stilovi koriste prefiks `hill-`. Sačuvani su odabiri pri povratku i osvježavanju te prekidi mjerenja na grafu i profilu. Simulator je odvojen od stvarne aktivnosti. Izvan produkcijskog paketa ostaju privatni izvozi, ogledni HTML i zaseban probni okvir novog taba.

## Provjera kandidata

- Prošlo je 899 Python testova na izdvojenim podacima, 4 Node testa i 51 ciljani Playwright scenarij, po 17 u Chromiumu, Firefoxu i WebKitu. Provjera tipova nema pogrešaka ili upozorenja. Vite build je prošao. Provjereni su oba smjera prelaska između alata, Pregled, izravni ulaz, simulacija, dohvat, prekidi, povrat odabira i promjena dana na 320, 390, 768, 1366, 1440 i 1920 px.
- U prvom pokretanju WebKit je nakon aktivacije service workera zaobišao dio simuliranih odgovora. Kroz razvojni proxy stigli su stvarni GET odgovori. U dostupnim tragovima bili su samo GET zahtjevi. Proba je zaustavljena, lokalni tragovi grešaka WebKita uklonjeni i u Hill Score testovima blokiran service worker. Druga proba na jednostavnom statičkom poslužitelju imala je jedan neuspješan ulaz i dvije prerane provjere datuma. Test sada čeka inicijalizaciju datuma. Završni paket provjeren je na zasebnom Vite poslužitelju bez proxyja prema produkciji.
- Od dodatnih 13 scenarija u Chromiumu prošlo je 11. Dva postojeća testa očekuju da stanu svi prečaci. Na prethodnom izdanju i kandidatu padaju iste provjere u `health-status.spec.ts:107` i `pulse-ox.spec.ts:28`. Pri širinama 1280, 1366 i 1920 px traka ima 1112 px, a 13 stavki treba 1163 px. Postoji unutarnje vodoravno pomicanje od 51 px. Preljev stranice je 0 px. Mjerenje je provedeno prije učitavanja Hill Scorea. Dodatno su na obje verzije prošle promjena noći, zatvaranje, povrat i ponovno učitavanje Health Statusa. Zajednički CSS i drugi alati nisu mijenjani.

## Aktivacija

Poslužitelj je ostao aktivan. Prije prebacivanja ulazne stranice dodani su provjereni resursi s novim imenima. Na lokalnoj adresi i postojećem Tailscale pristupu provjereni su status, 161 nepromijenjena ruta, svih 189 datoteka te 52 dodatna resursa prethodne verzije. Produkcijski Chromium s blokiranim upisima prošao je 17 koraka na svakoj adresi, na 1366 i 390 px. U prvoj provjeri za Pulse Ox tražen je izravno prikaz mjerenja. Nakon provjere njegova zadanog osobnog prikaza u zasebnoj skripti odabrana su i mjerenja. Cijeli slijed prošao je na obje adrese bez HTTP pogrešaka, pogrešaka stranice ili vodoravnog preljeva. Fizički uređaji nisu testirani.

SQLite v21 ostao je na istoj shemi. Provjere integriteta i stranih ključeva prošle su prije i nakon aktivacije. Usporedba sadržaja svih 53 tablice neposredno pri aktivaciji nije našla promjene. Nakon pregleda produkcije promijenilo se sedam tablica automatskih dohvata i povijesti Garminovih aktivnosti, zdravlja i Runna plana. Preostalih 46, uključujući svih 31 tablicu Prehrane, ostalo je jednako. Provjera koristi pristup bazi samo za čitanje. Sačuvane su sve 23 nepraćene datoteke u glavnoj kopiji.

## Povrat

Lokalno u `backups/GPS-20261216-hill-score-v2-02/` nalaze se provjereni paketi `before.zip` i `after.zip`, prethodni izvor, HTML i manifest, patch i skripta. Za povrat ovog izdanja iz korijena produkcijske kopije pokreni `py -3.14 -B backups/GPS-20261216-hill-score-v2-02/deliver.py rollback`. Prvo provjeri da nema kasnije aktivacije. Skripta provjerava prethodni paket i zadržane resurse, atomski vraća prethodni HTML te provjerava posluživanje na obje adrese. Povrat ne dira korisničke zapise. Trajni povrat izvora zahtijeva zaseban Git revert implementacije. Povrat na aktivnom sustavu nije izvođen.

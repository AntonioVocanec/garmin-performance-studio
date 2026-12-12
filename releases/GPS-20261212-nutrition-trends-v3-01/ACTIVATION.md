# Energija i sastav prehrane · Trendovi V3

**GPS-20261212-nutrition-trends-v3-01** · izvor `155bac3cfeeb1ea9592a86635638820db3d3536c` · prethodno [**GPS-20261212-nutrition-refresh-01**](../GPS-20261212-nutrition-refresh-01/ACTIVATION.md).

[Manifest i SHA-256](release-manifest.json) · [Rezultati provjere](verification.json)

## Što radi prikaz

U **Prehrana → Trendovi** prikaz se otvara na današnjem danu ako je u rasponu. Za razdoblje u prošlosti označen je zadnji dostupan dan. Moguće je prebaciti se na završene potvrđene dnevnike, odabrati jedan od šest nutrijenata i vidjeti pojedine obroke i namirnice. Izdvajanje jednog datuma iz usporedbe je privremeno. Usporedba uzima cilj svakog pojedinog datuma. Zbroj bilanci traži završene potvrđene dane s unosom i potrošnjom. Grafovi, tablice i izvoz ostaju dostupni.

Postojeći put za sažetke dobio je izbor `trendDetails=true`. Dodatni detalji čitaju se u istoj transakciji, iz neponištenih evidentiranih unosa. Nerealizirani planovi ostaju u planeru. Za UH se koristi jedinstvena osnovica kroz odabrano razdoblje. Ako EU usporedba nije potpuna, prikaz označava usporedbu iz dnevnika s ≈. Dani kojima nedostaju grami nemaju zaključak o manjku.

## Kako se određuju vlakna

Potvrda dnevnika označava potpunost evidentiranja obroka. U nekim izvornim zapisima USDA Foundation izostaje polje ukupnih vlakana (1079). Poznati dio iz sastojaka može već pokriti cilj. Manji nepotpuni zbroj sam po sebi ne utvrđuje da je unos ostao ispod cilja.

Za odgovarajući USDA ID, vrstu i opis sirove namirnice na 100 g, uz poznatu masu i udio porcije, usporedba zasebno prikazuje procjenu prema SR Legacy. U izračun procjene ulazi samo sastojak s praznim podatkom. Izvorna nula je valjana. Nema izmjene deklaracija, dnevnika ili spremljenih verzija, vanjskog poziva ni pretpostavljene nule za nepoznate sastojke.

- Foundation 2644283 → [suha leća, 172420](https://fdc.nal.usda.gov/food-details/172420/nutrients).
- Foundation 2346388 → [sirova salata iceberg, 169248](https://fdc.nal.usda.gov/food-details/169248/nutrients).
- Foundation 2646170 → [sirova pileća prsa, 171077](https://fdc.nal.usda.gov/food-details/171077/nutrients).

## Provjera i povrat

- Izolirani QA, 332 backend testa, 82 ciljana scenarija po pregledniku u Chromiumu i Firefoxu. Provjera tipova i dvije izgradnje s istim SHA-256. Širine za V3 od 320 do 1366 px, fizički uređaj OPEN.
- Lokalno i preko Tailscalea provjereni su zdravlje poslužitelja, svih 159 datoteka i 32 resursa specifičnih za prethodno izdanje. Provjereni su obuhvat, odabir dana, sve metrike, izvori vlakana, iznosi, graf, tablica, povratak i broj čitanja. Prethodno otvorena kartica učitala je stari modul poslije aktivacije.
- Poslužitelj je ponovno pokrenut postojećim zadatkom. Shema je ostala ista. SQLite integritet uredan, bez prekršaja stranih ključeva. Od 49 uspoređenih tablica 44 je potpuno jednako, u ostalima promijenjena su samo vremena osvježavanja. Nema izgubljenih ključeva.
- Sigurnosna kopija je u `backups/GPS-20261212-nutrition-trends-v3-01/`. Dok je ova verzija aktivna, iz korijena produkcijske kopije pokrenuti `py -3.14 backups/GPS-20261212-nutrition-trends-v3-01/deploy.py rollback` za povrat prethodnog HTML-a i triju serverskih modula, ponovno pokretanje i provjeru obiju adresa. Uskladiti Git zasebnim povratnim commitom. Bazu uvijek zadržati na aktualnom stanju radi novih unosa.

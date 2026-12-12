# Aktivacija Pregleda i Prehrane

Izdanje **GPS-20261212-daily-load-01** aktivirano je 12. prosinca 2026. Potvrda sadržaja na lokalnoj adresi i preko postojeće veze Tailscale zabilježena je u 09:38:50 po zagrebačkom vremenu. Izvor isporuke je `e322e34`. Prethodno aktivno izdanje bilo je [GPS-20261212-overview-01](../GPS-20261212-overview-01/ACTIVATION.md).

[Analiza učitavanja i preporuke](PERFORMANCE.md) · [Manifest](release-manifest.json) · [Provjere](verification.json)

## Opseg i postupak

- Potvrđeno je svih 111 prethodnih datoteka na obje adrese. Lokalna odstupanja od `dfc62aa` provjerena su prema prethodnom manifestu prije uključivanja devet praćenih datoteka u povijest. Nepovezane nepraćene datoteke ostale su lokalne.
- U dvije izdvojene radne kopije dobiveno je 112 istovjetnih datoteka. Lokalno su pripremljeni i provjereni arhivi oba izdanja, prethodni HTML, izvorne datoteke, razlike i skripta za povratak.
- Glavna grana pomaknuta je unaprijed bez prepisivanja povijesti. Dodana je 31 nova datoteka s oznakom sadržaja u nazivu. Nakon provjere sadržaja početni HTML zamijenjen je atomskom operacijom. Sačuvane su sve starije datoteke u mapi resursa, uključujući 2 285 izvan novog manifesta.
- Prethodno aktivni Python kod na disku odgovara kodu isporuke. Postojeći proces ostao je pokrenut. Isporuka ne mijenja shemu, korisničku bazu, mrežne postavke ni pristup Garminu. Izrada paketa i testovi nisu koristili aktivnu bazu.

## Rezultati provjera

| Provjera | Rezultat |
|---|---|
| Python 3.14, otkrivanje testova u `tests/` | 314/314 |
| `pnpm check` | 0 pogrešaka i 0 upozorenja |
| `pnpm build` | Prošao, oba paketa imaju jednak sadržaj |
| Chromium, opći scenariji i odvojena skupina za postavke prehrane | 313/313 i 24/24 |
| Firefox, ciljani scenariji | 53/53 |
| Usporedba performansi | 4/4 profila, 560 opažanja |
| Prije aktivacije, odvojene provjere prethodne verzije i kandidata | 5/5 i 5/5 |
| HTTP nakon aktivacije, zdravlje i SHA-256 svih datoteka | 112/112 lokalno i 112/112 preko Tailscalea, oba statusa uredna |
| Nakon aktivacije u Chromiumu | 12/12 scenarija za obje adrese i 2/2 usporedbe poziva |

Chromium je pokrenut u dvije skupine sa zasebnim testnim bazama zbog izmjena postavki profila u dijelu testova. Za test neprekinutog pomicanja kroz trening produljen je samo rok izvođenja s 30 na 60 s. Dva prolaska malim koracima na širini 390 px trajala su 39,3 s. Provjere sadržaja i smjera ostale su iste. Kod kamere ispravljene su dvije nereaktivne reference. Python je prijavio upozorenje o čišćenju simulirane HTTP pogreške 429 i upozorenje o zastarjeloj integraciji Starlette TestClient s httpx. Vite i dalje prijavljuje veličinu paketa ECharts.

Na obje produkcijske adrese provjereni su novi ulazi u Pregled i Prehranu te prethodni HTML s postojećim starijim resursima na širinama 390 i 1 440 px. Test je provjerio datum, prelazak između tabova, otvaranje i zatvaranje dijaloga za obrok, Zalihe, Katalog, povratak, širinu sadržaja i pogreške konzole, skripti i HTTP odgovora. Nisu zabilježene pogreške. Za preglednik su korištene produkcijske statičke datoteke, a podatkovni su zahtjevi preusmjereni na probne rute ili simulirane odgovore. Stvarni uređaj i upisi u korisničke podatke nisu testirani.

## Povratak s ovog izdanja

Dok je ovo aktivno izdanje, iz njegove lokalne mape `backups/GPS-20261212-daily-load-01` naredba `py -3.14 -X utf8 deploy.py rollback` provjerava identitet aktivnog HTML-a, vraća spremljeni početni HTML te provjerava prethodni manifest i stanje na obje adrese. Stari resursi ostaju dostupni. Postupak ne dira bazu i ne mijenja Git povijest. Ako se naknadno objavi drugo izdanje, najprije treba provjeriti njegov zapis aktivacije.

Lokalni `candidate.patch` bilježi cijelu promjenu od `dfc62aa`, a `from-reconciled.patch` samo razlike nakon usklađivanja s prethodno aktivnim kodom u `8c01ff6`. Za zaseban povratak izvora treba ih usporediti s trenutnom granom. Za ovaj povratak sučelja nije potrebno poništavati već aktivne popravke obrade Garminovih zahtjeva.

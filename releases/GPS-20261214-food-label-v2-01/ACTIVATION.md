# Nutrition Label Scanner V2

Izdanje GPS-20261214-food-label-v2-01 aktivirano je 14. prosinca 2026. Aplikacijski commit je `3a209f86b47c336d594afe86cf644eac335ab081`. Manifest obuhvaća i postojeći lokalni dodatak za prikaz usporedbi. Nema migracije baze.

## Očitavanje

Pri provjeri mlijeka model je preslikao ukupne šećere u dodane. Čitač sada zahtijeva zaseban prepisani redak s nazivom i odgovarajućim iznosom dodanih šećera u gramima. Podržani su hrvatski i engleski nazivi. Izričita nula i jednakost s ukupnim šećerima ostaju valjane. Provjera prijepisa ne može samostalno dokazati što piše na slici. Korisnik pregledava sliku i može ispraviti prijedlog.

Provjere se rade prije skaliranja porcije. Kod sumnjivih rezultata zadržavaju se ostala čitljiva polja. Postojeće vrijednosti zadržane iz ranijeg unosa označene su odvojeno. Obrazac provjerava i odnose nakon spajanja. Definicija UH ostaje nepoznata ako format nije dovoljno jasan. Izvorni USDA podaci, pravila dopuna, analitičke formule i raniji zapisi ostaju nepromijenjeni.

## Provjere

- Prošlo je 597 backend testova i provjera tipova bez pogrešaka i upozorenja. Dvije ponovne izgradnje dale su iste kontrolne zbrojeve kao isporučeni build.
- Chromium je obuhvatio Prehranu, zalihe, dodatke i Pregled V1. Od 271 zajedničkog scenarija prošlo je 270, a svih devet zasebnih prošlo je u izoliranim bazama. Test isteka skice Pregleda povremeno promijeni simulirani datum prije završetka zatvaranja dijaloga. Tada test vrati pogrešan datum za dashboard. Izvorni test prošao je u jednom od tri izolirana pokušaja. U zasebnoj QA provjeri s čekanjem događaja zatvaranja prošao je tri od tri puta. Kod Pregleda i njegov izvorni test ostali su nepromijenjeni.
- Prošlo je 38 ciljanih Firefox i tri WebKit scenarija. Fizička kamera ostaje OPEN.
- Završna serija sadržavala je 11 stvarnih OpenAI poziva na jednu javnu fotografiju ambalaže i deset kontrolnih tablica. Prethodila su četiri razvojna poziva, uključujući jedan čiji je testni skript prekinut poslije povratka odgovora. Završne odgovore provjerili smo i kroz obrazac, spremanje u QA katalog te prijenos u recept, dnevnik i trendove. U provjerama preglednika korišteni su snimljeni odgovori bez ponovnog slanja slika.
- Lokalno i preko Tailscalea potvrđeno je svih 164 datoteke i 40 prethodnih resursa izvan novog manifesta. Provjere dnevnika, kataloga, trendova i ranije otvorene kartice nisu upisivale probne podatke. Integritet baze i kopije uredan je, bez povreda stranih ključeva. Usporedba svih 52 tablice nije pokazala razlike.

## Povrat

Uz potvrdu da je ovo i dalje posljednje izdanje provjeriti lokalne izmjene i prethodni manifest. Iz produkcijskog korijena izvršiti

```powershell
py -3.14 -B backups/GPS-20261214-food-label-v2-01/deploy.py rollback
```

Time se vraćaju prethodni HTML i Python čitač, a resursi otvorenih kartica i aktualna baza ostaju sačuvani. Ponovno provjeriti oba pristupa, zdravlje servisa i uskladiti Git pregledanim povratnim commitom. Kopiju baze koristiti samo u slučaju zasebno potvrđenog oštećenja.

# Prehrana · Dnevna potrošnja i trendovi

Izdanje **GPS-20261212-nutrition-trends-01** temelji se na izvoru `ed3b11b645c5289fe3f9b7112a87c009e39b67ee`. Prethodno aktivno izdanje bilo je [GPS-20261212-current-day-01](../GPS-20261212-current-day-01/ACTIVATION.md).

[Manifest](release-manifest.json) · [Rezultati provjera](verification.json)

## Korisnički prikaz

Moj dan zadržava kalorije svake aktivnosti i razliku aktivnih i ukupnih kcal. Uklonjena su ponavljanja ispod aktivnosti, zajedničko podnožje i suvišna objašnjenja u Trendovima.

Dnevna potrošnja odvaja aktivne kalorije i mirovanje. Garminov ukupni iznos ima prednost. Kad nedostaje, prikaz zbraja obje sastavnice samo ako su obje poznate. Razlika unosa i potrošnje odnosi se na taj iznos. Procjena za cijeli dan zasebno prikazuje današnje aktivne kalorije i jučerašnji puni iznos mirovanja iz postojećeg izračuna. Treninzi se ne dodaju drugi put. Povijesne usporedbe ostaju vezane uz izvorne dnevne zapise.

Kada u odabranom rasponu nema vaganja, ostaju zadnja poznata masa i datum. Odabir razdoblja, kartice nutrijenata i grafovi prilagođeni su uskim zaslonima. Prikaz oko treninga razdvaja podatke o trčanju, usporedbe i prethodni dnevnik.

## Provjera i aktivacija

Završni build prošao je provjeru tipova, 320 backend testova, svih 358 Chromium scenarija u pet izoliranih skupina i 15 ciljanih Firefox scenarija. Raniji zajednički QA profil uzrokovao je sukobe pri paralelnim upisima. U završnoj provjeri svaka skupina ima vlastitu testnu bazu i jednog radnika. Test promjene širine provjerava stvarno iscrtane stupce. Snimke i testovi koriste sintetičke podatke.

Na lokalnoj i Tailscale adresi provjereno je po 116 datoteka, zdravlje poslužitelja i prikaz Prehrane. Fizički mobitel ostaje OPEN. Izdanje ne zahtijeva promjenu sheme ni ponovno pokretanje poslužitelja. SQLite provjera integriteta prošla je bez kršenja stranih ključeva. Usporedba s kopijom prije isporuke pokazala je 44 nepromijenjenih tablica od 49.

Kod prve zamjene skripta je uzela HTML iz međubuilda. Kontrola sažetaka izdvojila je samo `index.html`. Nakon provjere svih ostalih datoteka zamijenjen je HTML završnog builda i ispravljena putanja u spremljenom postupku. Ponovljena provjera obiju adresa prošla je za sve resurse i za otvaranje Mojeg dana, Trendova i povratak kroz povijest preglednika.

Sve tablice zadržale su broj redaka i prethodne ključeve. U pet tablica sinkronizacije osvježene su vremenske oznake i aktualna dnevna mjerenja. Prehrambeni zapisi i postavke ostali su nepromijenjeni.

## Povrat

Lokalna mapa `backups/GPS-20261212-nutrition-trends-01` sadrži prethodni i aktivirani frontend, izvorne datoteke, patch i provjerenu kopiju baze. Prije povrata provjeriti da je ovo izdanje još aktivno. Iz korijena projekta izvršiti `py -3.14 backups/GPS-20261212-nutrition-trends-01/deploy.py rollback`. Postupak atomski vraća prethodni HTML i provjerava odgovarajuće resurse na obje adrese. Stari resursi ostaju dostupni otvorenim karticama. Kod povrata sučelja ne vraća se baza.

# Prehrana · Namirnice, potrošnja i kuhanje

Izdanje **GPS-20261212-food-stock-ui-01** temelji se na izvoru `b3f6cfc17e6904c7e584aaa1150b38d4b53df516`. Prethodno aktivno izdanje bilo je [GPS-20261212-nutrition-trends-01](../GPS-20261212-nutrition-trends-01/ACTIVATION.md).

[Manifest](release-manifest.json) · [Rezultati provjera](verification.json)

## Korisnički prikaz

Dnevnik, Zalihe i Potrošnja prikazuju zajedničke lokalne ilustracije prema hrvatskim i engleskim nazivima. Prepoznavanje koristi cijele riječi i daje prednost izrazima s više riječi. Za nepoznat naziv prikazuje se pakiranje. U Zalihe → Katalog → Katalog namirnica odabirom ikone korisnik može promijeniti prikaz za taj naziv ili vratiti automatski odabir. Ručna promjena pamti se u tom pregledniku za istu adresu. Ilustracija može označavati širu skupinu. Izbor ne utječe na hranjive vrijednosti i ne dodaje vanjske pozive.

Katalog sadrži 84 ilustracije. 44 postojeće ilustracije recepata i 35 dodatnih dolaze iz [Microsoft Fluent Emoji](https://github.com/microsoft/fluentui-emoji/tree/1ffb34c752ecf5d402f04cfb4b392c77f57c54bc) uz postojeću MIT licencu na /licenses/fluent-emoji.txt. Pet novih lokalnih crteža prikazuje jogurt, ulje, šećer, tofu i začine.

U Potrošnji je odabir namirnica za kupovinu dostupan na cijelom retku. Jedinice i izračuni ostaju odvojeni. Potrošnja i oba pogleda Kuhinje koriste gornju tipku za osvježavanje. U Receptima su spremljeni recepti grupirani uz zasebnu radnju za unos. Sažetak prikazuje grame i znak ≥ kad je zbroj djelomičan. Puni podaci o pokrivenosti vlakana ostaju u detaljima.

Po isteku ručnog ili automatskog odbrojavanja oglašavaju se tri kratka tona. Vizualna obavijest radi i bez zvuka. Preglednik može odgoditi odbrojavanje u pozadini ili uskratiti zvuk. Fizički mobitel ostaje OPEN. Naknadno provjeriti zvuk uz uključen medijski zvuk, pauzu, povratak iz pozadine i ručnu promjenu ikone.

## Provjera i aktivacija

Završni build ima iste SHA-256 sažetke u QA i produkcijskoj izgradnji. Prošlo je svih 362 Chromium scenarija u pet izoliranih skupina, 22 ciljana Firefox scenarija i 320 backend testova. Zaseban test u oba preglednika izmjerio je izlazni signal putem Web Audio API-ja. Provjeren je povratak u otvoreni recept i pretraživanje ikona nakon ponovnog učitavanja. Testovi spremanja koriste izdvojene QA baze. U produkcijskom prikazu provjereni su Dnevnik, Potrošnja, oba podtaba Kuhinje, odbrojavanje, detalji zalihe, izbornik ikona i povratak kroz povijest preglednika. Nisu zabilježene pogreške konzole ni HTTP pogreške.

Na lokalnoj i Tailscale adresi provjereno je po 159 datoteka, zdravlje poslužitelja i prikaz Prehrane. Nema promjene sheme, ponovnog pokretanja poslužitelja ili probnih upisa u dnevnik. SQLite provjera integriteta prošla je bez kršenja stranih ključeva. Usporedba s kopijom prije isporuke pokazala je 49 nepromijenjenih tablica od 49.

## Povrat

U produkcijskom direktoriju pokrenuti `py -3.14 backups/GPS-20261212-food-stock-ui-01/deploy.py rollback` za atomsku zamjenu ulaznog HTML-a i provjeru prethodnog izdanja na obje adrese. Stari resursi ostaju dostupni otvorenim karticama. Kopije prije i poslije nalaze se u istom direktoriju kao `before.zip`, `after.zip` i `before.sqlite3`. Za trajni povrat izvora izraditi reverzni commit aplikacijskog commita nakon provjere lokalnih izmjena. Kod povrata sučelja sačuvati aktivnu bazu i naknadne unose.

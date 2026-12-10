# GPS-20261210-supplement-label-ocr-01

Čitljiv zapis „2 kapsule” popunjava količinu 2 i jedinicu kapsula. Podržani broj i jedinica razdvajaju se i kad ih model vrati kao jedan niz. Nečitka količina ostaje prazna. Jedinica se čuva ako je čitljiva.

Prijašnji odgovor modela reproducirao je kvar jer je brojčano čišćenje odbacilo „2 kapsule”. Novi ciljani test pokriva čitljivu količinu s odvojenom ili izostavljenom jedinicom, decimalni zarez, proturječne jedinice te dvosmislene i nedostajuće količine.

Stvarni OpenAI QA test koristio je postojeće dvije sintetičke fotografije, prednju stranu i deklaraciju. Dodatni slučaj upotrijebio je kopiju deklaracije sa zaklonjenim brojem porcije. Sva četiri OpenAI zahtjeva (po dva očitanja za svaki par) prošla su. Čitka porcija daje 2 kapsule, zaklonjena ostavlja količinu praznom, cink ostaje bez količine, a vitamin B12 zadržava µg. Testovi nisu spremali proizvode. Zabilježeni odgovori ponovljeni su kroz preglednički obrazac lokalno i preko Tailscalea nakon aktivacije, uz blokirane upise i bez novog OpenAI prometa. Fizička kamera ostaje otvorena za provjeru.

Na izoliranoj kopiji prošlo je 305 backend testova. Nakon preuzimanja novijeg polazišta ponovljeno je svih 12 testova dodataka prehrani. Aktivacija je ponovno pokrenula postojeći servis i zadržala noviji aktivni frontend. Lokalno i preko Tailscalea provjereni su health, katalog dodataka i 55 resursa dostupnih iz aktivnog HTML-a. SQLite v20 ima valjan integritet, nula povreda stranih ključeva i 48 jednakih tablica u odnosu na konzistentnu kopiju.

Sigurnosna kopija je u backups/GPS-20261210-supplement-label-ocr-01/before.sqlite3. U slučaju regresije, iz korijena repozitorija pokrenuti backups/GPS-20261210-supplement-label-ocr-01/restart.ps1 -Rollback dok produkcija još odgovara zabilježenom stanju. Time se vraća samo prethodni Python modul i ponovno pokreće postojeći servis. Aktivna baza i frontend ostaju dostupni s aktualnim podacima.

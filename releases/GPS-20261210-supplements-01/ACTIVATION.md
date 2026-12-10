# GPS-20261210-supplements-01

Dodaci prehrani dostupni su u Prehrana → Zalihe i uz obroke u Prehrana → Moj dan. Izdanje uključuje ručni unos, dvije fotografije deklaracije, AI provjeru uz izričitu suglasnost, raspored, jednokratnu potvrdu, ispravak i poništenje, verzije deklaracije, odabir bočice, evidenciju zaliha i prikaz doprinosa vitaminima i mineralima.

Konačni frontend uključuje aktivne promjene Prehrane oko treninga i Pregleda iz polazišta 917fc2d. Release commit obuhvaća dodatke i provjeru povrata. Preostali lokalni produkcijski izvori evidentirani su kontrolnim zbrojevima u manifestu. Aktivacija uključuje restart postojećeg zakazanog zadatka i migraciju SQLite v18 na v19.

Na kopiji produkcijske baze proveden je ciklus 18 → 19 → 18 → 19. Svih 40 postojećih tablica ostalo je sadržajno jednako. Prošla su 304 backend testa, provjera tipova, produkcijski build te po 8 završnih Chromium i Firefox scenarija. Raniji širi presjek od 42 Chromium i 17 Firefox scenarija odnosi se na prethodno integrirano polazište.

Na lokalnoj i Tailscale adresi potvrđeni su hash 106 frontend resursa, 27 resursa prethodne stranice i stvarni API kataloga. Na disku su potvrđena 1391 dodatna zadržana hashirana sredstva. Chromium smoke na 1366 i 390 CSS px obuhvatio je Zalihe, obrazac s dvije fotografije, Moj dan, dvije neovisne sklopke te prethodni HTML uz novi backend. Dashboard i energija bili su simulirani u smokeu. Produkcijski upisi nisu izvršeni.

SQLite v19 prošao je integrity_check i foreign_key_check. Između sigurnosne kopije i završne provjere 35 tablica ostalo je sadržajno jednako. U pet sinkronizacijskih tablica zadržan je isti broj redaka i svi prethodni ključevi. Test stvarnog OpenAI poziva i fizičkog telefona ostaje OPEN.

## Povrat

Konzistentna kopija baze v18, prethodni frontend i izvori te skripte povrata nalaze se u backups/GPS-20261210-supplements-01. Dok je upravo ovo izdanje aktivno, pokrenuti backups/GPS-20261210-supplements-01/restart.ps1 -Rollback. Skripta zaustavlja zakazani dashboard, sprema konzistentnu kopiju aktualne baze, vraća kompatibilnu oznaku sheme v18, zadržava nove zapise dodataka i vraća prethodni kod i frontend. Povrat aplikacije zadržava aktualnu bazu i postojeću Git povijest. Ponovna migracija v19 provjerava i preuzima sačuvane tablice.

## Naknadna provjera posluženog frontenda

Nakon aktivacije poslužen je još jedan frontend s dodatnim lokalnim izmjenama Prehrane oko treninga. Ponovljena su oba produkcijska scenarija za Dodatke prehrani. Na lokalnoj adresi i preko Tailscalea potvrđeno je 56 resursa dosegljivih iz trenutačno posluženog HTML-a. Kontrolni zbrojevi tog frontenda zabilježeni su u active-frontend-recheck.json. Izvorni manifest i dalje opisuje artefakt prve aktivacije.

Skripta povrata provjerava identitet aktivnog frontenda. Za naknadni frontend prvo treba sačuvati njegove resurse i uskladiti točku povrata kako bi se očuvale paralelne izmjene.

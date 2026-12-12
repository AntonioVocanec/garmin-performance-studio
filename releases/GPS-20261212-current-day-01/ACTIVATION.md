# Automatska promjena dana u cijeloj aplikaciji

Izdanje **GPS-20261212-current-day-01** aktivirano je 12. prosinca 2026. Provjera obje adrese završila je u 11:52:19 po zagrebačkom vremenu. Izvor je `a72e80d`. Prethodno aktivno izdanje bilo je [GPS-20261212-recipe-substitution-01](../GPS-20261212-recipe-substitution-01/ACTIVATION.md).

[Rezultati provjera](verification.json) · [Manifest](release-manifest.json) · [Scenariji za promjenu dana](../../tests/e2e/current-day.spec.ts)

## Ponašanje

- Svako novo učitavanje kreće na današnjem datumu u vremenskoj zoni Europe/Zagreb. Isto vrijedi za obnovljene kartice i ponovni pokušaj učitavanja modula. Datum ne ovisi o vremenu posljednjeg zapisa na Garminu.
- Pregled, Trening & Load, Prehrana i Laboratorij dijele isti odabrani datum. Stranica na današnjem danu prati ponoć i nakon duljeg mirovanja preskače propuštene dane. Sat se provjerava lokalno, bez redovitih mrežnih poziva za provjeru datuma. Zakašnjeli odgovor za jučer ne vraća stari prikaz.
- Pri aktivnom pregledu povijesti ručni odabir ostaje dostupan kroz promjene kartica unutar aplikacije. Nakon povratka iz pozadine preko noći ili ponovnog učitavanja otvara se današnji dan. Aplikacija ne sprema odabrani dan kao postavku.
- Promjena čeka zatvaranje dijaloga ili dovršetak spremanja u Prehrani. Nacrt obroka i bilješke ne prenose se na drugi dan. Nedatirani nacrti recepta i profila ostaju odvojeni od dnevnih unosa.
- Stranicu koja je bila otvorena prije aktivacije treba jednom ponovno učitati radi preuzimanja novog koda.

## Provjere

- Prošlo je 320 Python testova. Svelte provjera završila je bez grešaka i upozorenja. Vite je izradio paket uz postojeće upozorenje o veličini datoteke ECharts.
- Pokriveno je svih 356 scenarija u Chromiumu u izdvojenim bazama. Nakon sukoba u početnim paralelnim probama, testovi ciljeva prehrane, postavki obroka i dodataka pokrenuti su zasebno. Od 344 testa u glavnoj skupini prošla su 343. Istodobne izmjene testnog profila dovele su do odgovora HTTP 409. Svih 11 testova iz datoteke `nutrition.spec.ts` prošlo je pri uzastopnoj provjeri u novoj bazi. Popis uspješnih scenarija provjeren je bez dvostrukog brojanja.
- Svih 12 scenarija promjene dana prošlo je u Chromiumu, Firefoxu i WebKitu te u mobilnoj emulaciji širine 390 px. Testiran je i sustav postavljen na američku vremensku zonu. Sat i vanjski odgovori bili su simulirani.
- Prije i poslije aktivacije provjereni su status poslužitelja i SHA-256 svih 116 datoteka preko lokalne adrese i Tailscalea. Na objavljenim datotekama prošlo je po 12 scenarija u Chromiumu na svakoj adresi. Za korisničke i Garminove podatke korišteni su simulirani odgovori.
- Promijenjen je samo frontend. Nije bilo restarta poslužitelja, migracija, promjene mrežnih postavki ni izmjene korisničke baze.

## Povratak

Lokalno su sačuvani prethodni HTML, izvorne datoteke, razlika izvora i oba provjerena paketa. Pri zamjeni početnog HTML-a zadržani su raniji resursi otvorenih kartica. Ako je ovo izdanje i dalje aktivno, u mapi `backups/GPS-20261212-current-day-01` naredba `py -3.14 -X utf8 deploy.py rollback` vraća prethodni HTML i provjerava prethodno izdanje na obje adrese. Povratak ne prepisuje povijest Gita.

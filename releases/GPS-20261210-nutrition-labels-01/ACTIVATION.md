# Sažetiji prikaz aktivnosti i mikronutrijenata

Aktivni frontend izdanja `GPS-20261210-nutrition-labels-01` izgrađen je iz commita `9bca384f3f17f3435f7fbc3f27dff65efd98e88d`. Polazište je `GPS-20261210-source-refresh-01` na verificiranom commitu `6131e3430e0b790c8ddb7673d195b6960b8b9de3`.

U Prehrani svaki redak aktivnosti prikazuje ikonu, jedan naziv i pripadajuće kalorije. Aktivnost bez naziva koristi vrstu kao zamjenski naziv. Kada naziv sam ne prenosi oznaku vrste, ikona ima pristupačan naziv. U prikazu vitamina i minerala sažetak koristi simbol, količinu i postojeću usporedbu s ciljem. Otvoreni redak imenuje nutrijent uz dnevnu referencu i izvornu jedinicu. Osobni cilj ima zasebnu oznaku. Za nepoznate simbole i zapise s preklapajućom referencom tekst ostaje vidljiv. Promjena se odnosi na frontend.

## Provjere

- Typecheck ima 0 pogrešaka i 0 upozorenja. Produkcijski build i 276 backend testova prošli su u izoliranoj kopiji.
- Puni Chromium obuhvatio je 278 prolaza u četiri skupine. Ciljani Firefox obuhvatio je 18 prolaza. U početnom testu očekivani tekst dvaju redaka nije dopuštao razmak prije kalorijske vrijednosti. Ispravljena je provjera razmaka i ponovljena zahvaćena skupina Chromium testova te ciljani Firefox paket nad istim buildom.
- Produkcijski Chromium provjerio je imenovano bicikliranje i trčanje, njihove ikone i otvaranje željeza s referencom 14 mg. Lokalna širina prikaza bila je 1366 px, a preko Tailscalea 390 px. Na obje adrese prošli su sva četiri modula, health te provjera svih 92 resursa prema manifestu. Produkcijska provjera koristila je postojeće zapise i imala 0 API upisa i 0 iznimaka stranice. Fizički telefon ostaje otvoren za provjeru.
- Kartica otvorena prije aktivacije zadržala je nespremljeni tekst i učitala odgođeni modul. SQLite integrity_check vratio je ok. Povreda stranih ključeva bilo je 0. Usporedba s kopijom potvrdila je sadržaj 30 nutritivnih tablica i prethodne ključeve u deset ostalih tablica.

## Povrat

Lokalna sigurnosna kopija nalazi se u `backups/GPS-20261210-nutrition-labels-01`. Za povrat provjeriti prethodni frontend prema datoteci `previous-manifest.json` te atomski vratiti `previous-live-dist/index.html` u `dist/index.html`. Zadržati hashirane resurse obaju izdanja i aktivnu korisničku bazu. Ponoviti provjeru glavnih modula i kontrolnih zbrojeva lokalno i preko Tailscalea. Aktivacija je provedena bez restarta poslužitelja.

# Povratak u otvoreni rad

Aktivno izdanje GPS-20261210-session-resume-01 ima izvorni commit `30e52d40de556934104b1882ee39cdc6c1f48629`. Prethodno izdanje bilo je GPS-20261210-training-scroll-01.

Na prethodnom buildu ponovno učitavanje otvorene kartice izgubilo je novi recept sa sastojkom i zatvorilo profil s uređenim ciljem. Nacrti i otvorenost postojali su samo u memoriji dokumenta. U zasebnoj QA provjeri Chromium je odbacio karticu prije korisne završne obavijesti. Zato se stanje zapisuje u sessionStorage pri uređivanju i na događajima životnog ciklusa. Obnova provjerava unos u povijesti, adresu i odabrani datum. Fokus i spremanje i dalje pripadaju odgovarajućem obrascu. Ponovno otvaranje nacrta ne šalje zahtjev za spremanje. Vrijeme zadnje potvrde osjećaja ostaje izvorno.

Na istom datumu osvježavanje čuva odabranu aktivnost, nacrt RPE-a i dnevnički unos. Profil i ciljevi zadržavaju verziju na kojoj je korisnik započeo uređivanje. Zadnje poznate podatke za isti datum moguće je prikazati tijekom ponovne provjere izvora.

## Verifikacija

- Python 3.14 prošao je 274 testa u izoliranom okruženju. Svelte typecheck završio je s 0 pogrešaka i 0 upozorenja. Vite produkcijski build uspješno je izrađen.
- Cijeli Chromium paket na konačnom buildu prošao je 276 od 276 scenarija u četiri odvojene QA baze. Test s privremenim Chromium profilom izravno je odbacio karticu kroz preglednikov tabs.discard i na novom dokumentu potvrdio document.wasDiscarded. Testirani su recept i profil.
- Ciljani Firefox paket imao je 25 prolaza. Dva scenarija ovisna o Chromiumovim mogućnostima zamrzavanja i odbacivanja izvedena su u Chromiumu. Firefox je prošao scenarije vidljivosti, ponovnog učitavanja, kretanja po podkarticama i zadržavanja nacrta.
- Navigacija obuhvaća četiri glavna modula i 20 sekundarnih grupa te lokalne nutritivne i laboratorijske podkartice. Testovi obuhvaćaju sastojak i porcije, izbornik ikona, izmijenjeni cilj u profilu, dnevničku bilješku i bilješku RPE-a uz odabranu aktivnost.
- Produkcijski Chromium lokalno na širini 1366 px i preko Tailscalea na širini 390 px vratio je nacrt recepta i otvoreni profil te otvorio sva četiri glavna modula. Produkcijski smoke imao je 0 pokušaja pisanja kroz API i 0 iznimaka stranice. Otvorena kartica prethodnog izdanja zadržala je tekst i učitala odgođeni modul.
- Na svakoj adresi provjeren je SHA-256 za 92 aktualna i 20 prethodnih resursa. SQLite integrity_check je OK, provjera stranih ključeva ima 0 prijava. Svih 30 nutritivnih tablica prošlo je usporedbu sa sigurnosnom kopijom. Prethodni ključevi provjereni su u 10 ostalih tablica.

## Povrat

Lokalna mapa `backups/GPS-20261210-session-resume-01` sadrži konzistentnu prethodnu bazu `pre-activation.sqlite3`, prethodni frontend i manifest, arhivu izvora te verificirani paket novog frontenda. Za povrat ovog frontend izdanja provjeriti `previous-live-dist` prema `previous-manifest.json` i atomski vratiti prethodni index.html u dist. Hashirani resursi obje verzije ostaju dostupni. Zadržati aktivnu korisničku bazu. Ponoviti provjeru resursa i /api/health lokalno i preko Tailscalea.

## Granice provjere

Obnova pripada istoj kartici preglednika s dostupnom pohranom sesije. Namjerno zatvaranje kartice, brisanje pohrane ili pokretanje druge kartice zasebni su slučajevi. Aktivni zahtjev za spremanje ili vanjsku obradu ne ponavlja se automatski.

Fizički Android/iPhone ostaje OPEN. Na uređaju otvoriti novi recept, unijeti naziv, sastojak i količinu, prijeći u drugu aplikaciju i vratiti se preko popisa nedavnih aplikacija. Ponoviti s nespremljenim osobnim ciljem. Provjeriti da su polja i odabrani datum sačuvani, pa zatvoriti bez spremanja.

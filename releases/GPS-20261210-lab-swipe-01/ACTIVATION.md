# Mobilni Laboratorij i povlačenje ulijevo

Produkcijski frontend izdanja `GPS-20261210-lab-swipe-01` izgrađen je iz commita `052c301f5afd58e438e848f1d310991cba0c7498`. Prethodno aktivno izdanje bilo je `GPS-20261210-nutrition-labels-01`, verificirano na `81be195c4bd5fd0a8c6198ce7728ea7d49765055`.

## Uzrok i popravak

U Laboratoriju pod Oporavak → San tekst uz graf trajanja sna obuhvaća i objašnjenje osobne reference. Zajedničko pravilo za oznake iznad grafikona prisiljavalo je cijeli tekst u jedan redak. Na prethodnom produkcijskom izdanju, pri širini od 390 CSS px, izmjerena širina oznake bila je 628 px, ukupna širina pomičnog sadržaja 656 px, a vodoravni pomak nakon geste 266 px.

Duge se oznake sada prelamaju unutar kartice. Promjena je ograničena na prikaz opisa grafikona. Sve geste obrađuje postojeći preglednik i aplikacija.

## Provjere

- Oba nova regresijska scenarija reproducirala su propust na prethodnom buildu. Na završnom buildu provjereni su cijeli tekst osobne reference pri 320, 360, 390 i 430 px, vodoravna i dijagonalna gesta na sadržaju te zasebna gesta na sekundarnoj navigaciji.
- Typecheck ima 0 pogrešaka i 0 upozorenja. Produkcijski build, svih 276 backend i svih 280 Chromium testova su prošli. Ciljani Firefox paket ima 12 prolaza. Jedan Chromium-specifičan test dodirne geste preskočen je u Firefoxu.
- Produkcijski Chromium s emuliranim dodirom provjeren je lokalno na 320 px i preko Tailscalea na 390 px. Puna oznaka reference stala je u tri odnosno dva retka. Nakon povlačenja bočni pomak sadržaja na obje je adrese bio 0 px. Prošli su okomiti skrol, vodoravno pomicanje sekundarne navigacije, četiri podkartice oporavka, šest skupina Laboratorija te otvaranje četiriju glavnih modula. Zabilježeno je 0 pogrešaka stranice, 0 HTTP pogrešaka i 0 API upisa u tim scenarijima.
- Na svakoj su adresi provjereni health, svih 92 resursa aktivnog manifesta i 21 resurs prethodnog izdanja s drugim nazivom. Kartica otvorena prije aktivacije zadržala je nespremljeni tekst pretrage i naknadno učitala modul usporedbe. Poslužitelj je ostao pokrenut.
- SQLite provjera integriteta prošla je uz 0 povreda stranih ključeva. Usporedba sa sigurnosnom kopijom potvrdila je sadržaj 30 nutritivnih tablica i prethodne ključeve u deset ostalih tablica.
- Fizički Android/iPhone ostaje OPEN. Na uređaju otvoriti Laboratorij → Oporavak → San i povući ulijevo preko kartice. Sadržaj treba ostati poravnat. Potom pomaknuti sadržaj okomito i prijeći prstom preko sekundarnih navigacijskih stavki.

## Povrat

Provjerena sigurnosna kopija nalazi se u `backups/GPS-20261210-lab-swipe-01`. Za povrat provjeriti `previous-live-dist` prema `previous-manifest.json` i atomski vratiti prethodni `index.html` u `dist`. Zadržati hashirane datoteke obaju izdanja i trenutačnu korisničku bazu. Nakon povrata provjeriti health, resurse i glavne module lokalno i preko Tailscalea.

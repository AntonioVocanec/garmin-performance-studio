# GPS-20261215-entry-keyboard-02

Aplikacijski commit `4a323296be465f336329450cfd83d4d7b5076282`. Polazište `GPS-20261215-run-clarity-01` na `6b7ee98bca804f2f804fae819f39534d5a6b7dd9`.

## Detalji unosa u dnevniku prehrane

Izdanje 01 za ovu doradu zaustavljeno je prije zamjene produkcijskih datoteka jer je u međuvremenu aktivirano izdanje analize trčanja. Ovaj build uključuje i tu izmjenu.

Izvorni prikaz imao je jedan stupac i ignorirao je smanjenu vidljivu visinu dijaloga pri uređivanju. Na 320, 390 i 430 px niže vrijednosti ostale su prekrivene tipkovnicom. Na maloj visini ili pri smanjenju vidljivog prostora sada koristimo dva stupca, uže zaglavlje i jedan isti izračun iz izvornog zapisa. Kod velikog teksta stupci se mogu prelomiti. Pri ponovnom fokusiranju količine nakon pregleda vitamina aplikacija poravna polje i prikaz bez pomicanja pri svakom znaku. Spremanje ostaje izričito.

## Provjera završnog izdanja

- Provjera tipova bez pogrešaka i upozorenja. Uspješan Vite build. Prošlo je 687 Python testova, 33 ciljanih Chromium te 25 ciljanih Firefox i 4 WebKit scenarija. Paketi pokrivaju uređivanje i izračune, povrat s mikronutrijenata, kalendar i brzi unos. Chromium uključuje i spremanje, zalihe, recepte, ponavljanje zahtjeva i dodatke te tri scenarija navigacije za analizu trčanja.
- Sintetički primjer promjene šećera s 5 g na 10 g. Ispitane su simulacija smanjene vidljive visine, promjena odmaka, promjena visine cijelog prikaza, fokus, odustajanje i dostupnost spremanja pri 200 % teksta. Na uobičajenoj veličini teksta izmjerene su granice polja i osam nutritivnih vrijednosti na 320 × 360, 390 × 450 i 430 × 510 px vidljivog prostora. Fizički Android i iPhone ostaju OPEN. Na telefonu otvoriti količinu, upisati 10 g, pregledati vrijednosti iznad tipkovnice, zatvoriti tipkovnicu, otvoriti vitamine i vratiti se na količinu pa odustati.
- Lokalna i Tailscale provjera za ulaz izravnom poveznicom i preko navigacije, namirnicu i recept, simuliranu tipkovnicu, odustajanje i ponovno otvaranje. Nema slanja obrazaca ni pogrešaka konzole. Kartica prethodne verzije zadržala je upit i učitala odgođeni modul.
- Po adresi provjereno je 167 aktivnih datoteka, 41 dodatnih resursa prethodnog izdanja i 149 API putanja. Bez promjena poslužiteljskog koda i sheme. Integritet kopije i aktivne baze je uredan, bez neispravnih stranih ključeva. Provjereno je 52 tablica, od čega 49 nepromijenjenih. Nema nestalih ključeva ni promjena u tablicama prehrane i dodataka.

## Povrat

Kopija baze, izvor, stare i nove datoteke te snimke sintetičkog prikaza nalaze se u `backups/GPS-20261215-entry-keyboard-02/`. Za izravan povrat iz ovog izdanja pokreni iz produkcijske kopije `py -3.14 -B backups/GPS-20261215-entry-keyboard-02/deliver.py rollback`. Skripta vraća prethodnu ulaznu stranicu i provjerava resurse. Git se usklađuje zasebnim povratnim commitom. Baza ostaje aktualna kako bi se sačuvali novi unosi.

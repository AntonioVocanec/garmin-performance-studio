# GPS-20261213-nutrition-macros-01

Izdanje je aktivirano i provjereno 2026-12-13T08:59:09.595403+01:00. Izvorni commit je `167756b7cc40c33925a4deaf4f9688e3da3b20c1`. Prethodno aktivno izdanje je `GPS-20261213-stock-nav-01` na Git polazištu `a0e900de832ea8d75f1d4fea06981be0277570ff`.

## Kako se računaju makronutrijenti

Dnevnik, stavke obroka, sažetak obroka, recepti, priprema porcija, Trendovi i simulacija zamjene obroka koriste zajednički izračun iz zabilježenih količina. Prije promjene jedan sastojak s nepoznatom definicijom mogao je prebaciti cijeli recept, obrok, dan ili razdoblje na izvorne ugljikohidrate.

- Za svaki sastojak koristi se njegova spremljena verzija. Ugljikohidrati koji već isključuju vlakna ostaju nepromijenjeni. Kad definicija uključuje vlakna, postojeća pretvorba oduzima vlakna jednom. Ako vlakna nisu izrijekom navedena, dopuštena je postojeća provjerena USDA procjena. Izričita nula ima prednost.
- Kad se definicija ili pretvorba ne može utvrditi, ostaje deklarirana količina tog sastojka uz oznaku približne usporedbe. Ako nedostaje sama količina, prikazuje se poznati dio. Nula i nedostupan podatak ostaju odvojeni. Izvorne deklaracije, strogi usporedivi zbrojevi, energetske vrijednosti, ciljevi, planovi i povijesni zapisi ostaju sačuvani.
- Izračun se prilagođava udjelu porcije i stvarno zabilježenoj količini prije prikaznog zaokruživanja. Sažetak prikazuje cijele grame, detalji trenda mogu prikazati decimalu. Usporedba dnevnika s Trendovima koristi evidentirane obroke. Planirane stavke ostaju posebno dostupne.

## Provjera

- Sintetički recept u QA s tri definicije ugljikohidrata za jednu i pol porciju daje 60 g, uz izvornih 67,5 g iz izvornih deklaracija, 9 g proteina i 0 g masti. Promjena datuma ili dodavanje druge vrste deklaracije na drugi datum ne mijenja rezultat. Za dan sa samo planiranom porcijom provjereno je da nijedan makronutrijent ne prelazi u evidentirani unos.
- Prošlo je 446 backend testova. Svelte i TypeScript završili su bez pogrešaka i upozorenja. Vite i dalje javlja upozorenje o veličini paketa. Pri ponovnim izgradnjama razlikovala su se neka imena i raspored minificiranih simbola. Neovisna izgradnja u četvrtom pokušaju podudara se za svih 163 datoteke. Isporučeni su bajtovi provjereni u preglednicima.
- Potvrđena su 442 različita Chromium scenarija. U skupnom pokretanju od 434 prošla su 433. Provjera redoslijeda podsekcija Pregleda na 1440 px propustila je zadnju sekciju pri paralelnom pokretanju. Prošla je u zasebnom ponavljanju na istom buildu. Šest scenarija s vlastitim bazama i dvije provjere skrolanja na 390 px prošli su zasebno. Prošlo je 26 ciljanih provjera u Firefoxu i šest u WebKitu. Fizički uređaji ostaju OPEN.
- Lokalna i Tailscale adresa potvrdile su health, sadržaj svih 163 datoteka i 41 dodatnu datoteku prethodnog izdanja. Otvorena kartica zadržala je upisani pojam za pretraživanje i učitala Potrošnju nakon aktivacije.
- Na obje adrese provjereni su Moj dan, promjena datuma, večera i njezin sažetak, napredak, prikaz vlakana, ugljikohidrata, proteina i masti u Trendovima te povratak u dnevnik. Nije bilo pogrešaka preglednika ni upisa u Prehranu. Izračuni šest stavki podudaraju se za 106 unosa u 42 obroka na 16 dana s unosima.
- Baza i sigurnosna kopija prošle su provjere integriteta i stranih ključeva. Svih 49 tablica zadržalo je prethodne ključeve i broj redaka. U 44 tablice sadržaj je identičan. Promjene ostalih pet odnose se isključivo na vremena sinkronizacije u Runni, zdravstvenim zapisima i predmemoriji aktivnosti. Shema ostaje na verziji 21.

## Povrat

Privatna mapa `backups/GPS-20261213-nutrition-macros-01/` sadrži kopiju baze, prethodni izvor, HTML, manifest, arhive resursa i patch. Dok je ovo izdanje aktivno, iz produkcijske mape pokreni `py -3.14 backups/GPS-20261213-nutrition-macros-01/deploy.py rollback`. Postupak vraća prethodne učitane Python module i HTML, ponovno pokreće postojeći zadatak i provjerava prethodne resurse na obje adrese. Novi modul ostaje izvan uporabe. Naknadni zapisi u bazi ostaju sačuvani. Git se usklađuje zasebnim povratnim commitom nakon pregleda izmjena.

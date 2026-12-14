# Dnevnik i odabir spremljenih namirnica

**GPS-20261214-journal-catalogue-02** · 14. prosinca 2026. · [Manifest](release-manifest.json) · [Rezultati](verification.json)

Izvor aplikacije `b81ecce78a07fae62ced365c2735cc8cecc82584` uključuje prethodno aktivno izdanje `GPS-20261214-run-reliability-01` s verifikacijskim commitom `a1dd4d12a20a897956993fa1c5054ff2044e1a12`.

## Ispravci

- Pri brzom ponovnom otvaranju dnevnika zakašnjelo zatvaranje prethodnog dijaloga prekidalo je novo čitanje. Dnevnik je ostao na poruci „Učitavam zapis…”. Sada se čitanje prekida samo ako je dijalog još zatvoren. Testovi obuhvaćaju odgođeni odgovor, skicu bez mreže, promjenu dana tijekom uređivanja i povratak na izvorni datum nakon isteka. Pravila čuvanja skica ostala su ista.
- Prebrza obrada opisa obroka znala je pretražiti USDA prije nego što je stigao lokalni katalog. Unos teksta i izbor fotografije ostaju dostupni dok traje dohvat. Obrada čeka završetak dohvata. Ako katalog nije dostupan, moguće je ponoviti dohvat ili pretraživati USDA ručno. Test provjerava očuvanje korisničkog upita te odsutnost automatskog USDA zahtjeva pri pogrešci i lokalnom podudaranju.
- Test isteka sada simulira podatke zatraženog datuma. Test povratka iz Prehrane provjerava aktualni gumb Body Battery s vrijednošću 70/100. Nema promjena nutritivnih izračuna, trajanja skica, Python poslužitelja ili sheme baze.

## Završna provjera

- Provjera tipova prošla je bez pogrešaka i upozorenja. Dvije izgradnje završnog izvora daju iste kontrolne zbrojeve svih 164 datoteka. Ostaje upozorenje o veličini JavaScript paketa. Pri ranijem pokušaju prijenosa Git je zaustavio aktivaciju zbog novijeg izdanja analize trčanja. To izdanje je uključeno u ovaj build, a pregledničke provjere su ponovljene.
- Chromium je obuhvatio Prehranu, zalihe, dodatke i Pregled V1. Prošlo je 278 zajedničkih i 9 zasebnih scenarija te još 10 ponavljanja testova dnevnika. Ciljani Firefox ima 17 prolaza, a WebKit 6. AI i vanjski odgovori u tim testovima bili su simulirani. Fizički uređaj ostaje OPEN.
- Prošlo je 614 Python testova na `20321590bf2f681a76b665ff9f13c8abaa35ad23`. Python kod, njegovi testovi i requirements.txt identični su završnom izvoru. Ostaje upozorenje Starlette testne ovisnosti.
- Lokalno i preko Tailscalea provjereni su zdravlje, HTML, manifestirani resursi, još 39 prethodnih resursa, ponovno otvaranje dnevnika, obrazac za AI unos, izbor fotografije, trendovi i obrazac za deklaracije bez spremanja ili slanja fotografija. Ranije otvorena kartica zadržala je upit za recept i naknadno učitala potrošnju.
- Provjereni su kopija i aktivna baza, integritet i strani ključevi. Pregledano je 52 tablica, bez izgubljenih ključeva. Nepromijenjeno je 52 tablica. Detalji ostaju lokalno u privatnoj mapi sigurnosne kopije.

## Povrat

Potvrditi da je ovo posljednje aktivno izdanje i pregledati radnu kopiju. U korijenu produkcije pokrenuti `py -3.14 -B backups/GPS-20261214-journal-catalogue-02/deploy.py rollback`. Postupak vraća prethodni HTML uz zadržavanje svih resursa i aktualne baze. Provjeriti obje adrese i uskladiti Git pregledanim povratnim commitom. Kopija `backups/GPS-20261214-journal-catalogue-02/before.sqlite3` služi oporavku podataka samo u slučaju zasebno utvrđenog oštećenja.

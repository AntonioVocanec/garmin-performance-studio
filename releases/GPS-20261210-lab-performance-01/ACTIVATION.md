# Odgođeno iscrtavanje u Laboratoriju

Izdanje `GPS-20261210-lab-performance-01` koristi aplikacijski commit `81becf9d2116806f4e20b6d780370dbf58d727ab` i nastavlja izdanje `GPS-20261210-ui-polish-01`.

## Promjene

Odabrani grafikoni oporavka i temperature kože pripremaju se kad se približe pomičnom sadržaju ili korisnik dođe na njih tipkovnicom. Prvi graf manjka sna ostaje izravan. Za odgođene grafikone mjesto se rezervira unaprijed. Graf zadržava fokus pri pripremi i osvježavanju. Arhiva nalaza čita se pri približavanju odjeljku Nalazi, a korelacije se pripremaju kad je njihov odjeljak otvoren. Zadržani su izvorni podaci, filtarski rasponi, osobne reference, izvori i CSV.

Snimka hladnog ulaska na prethodnom buildu pri 390 CSS px pokazala je tri inicijalizirana grafikona. Grafovi trajanja sna i temperature kože bili su 485 i 1.523 CSS px ispod vidljivog sadržaja. U kandidatu s istim rasporedom nakon početnog učitavanja spreman je prvi graf. Ostali se potvrđeno prikazuju pri pomaku do njih. Arhiva više ne troši lokalni zahtjev pri početnom otvaranju. Prvo otvaranje Nalaza provjereno je s točno jednim čitanjem arhive.

## Provjera i aktivacija

- Završni frontend prošao je 284 Chromium i 278 backend testova te typecheck bez pogrešaka i upozorenja. U ciljanom Firefox paketu prošlo je 65 scenarija, jedan je preskočen zbog Chromium geste, a otvaranje korelacija jednom je isteklo pri kliku. Isti scenarij prošao je tri uzastopna ponavljanja nad istim buildom uz završni test. Novi regresijski test odgođenog rada reproducirao je propust na prethodnom buildu.
- U preglednicima su potvrđeni tipkovnički fokus, odabir datuma, izvoz CSV-a, precizni opisi grafikona, otvaranje izravnih poveznica i postojeći pregled nalaza. Visual QA izveden je na 320, 390 i 1366 CSS px. Fizički uređaj ostaje otvoren.
- Na produkciji su lokalno i preko Tailscalea prošla sva četiri modula, graf Mjerenja i dohvat Nalaza. Provjerena su 104 resursa po adresi, bez upisa i bez HTTP ili JavaScript pogrešaka u provjerenim tokovima. Prethodno otvoreni tab zadržao je tekst i učitao odgođeni modul. SQLite provjera integriteta i stranih ključeva prošla je uz očuvane zapise. Aktivacija je izvršena bez restarta poslužitelja.

## Povrat

Kopija baze, prethodni izvor, prethodni frontend i manifest nalaze se u `backups/GPS-20261210-lab-performance-01`. Za povrat potvrditi kontrolne zbrojeve prema prethodnom manifestu i atomski vratiti prethodni `index.html`. Zadržati aktivnu korisničku bazu i hashirane datoteke obaju izdanja. Nakon povrata provjeriti obje adrese.

## Usporedno mjerenje

`module-navigation.spec.ts` ponovljen je osam puta po buildu i po profilu, uz iste sintetičke odgovore, zasebne svježe baze i bez paralelnog regresijskog paketa. Prijelaz Trening → Laboratorij mjeri se do završetka prikaza datuma temperature kože. Početak je klik navigacije u istom automatiziranom slijedu.

| Medijan | Prethodno | Aktivno |
|---|---:|---:|
| Desktop | 43 ms | 34 ms |
| Mobilni viewport | 14 ms | 10 ms |
| Mobilni viewport uz 4× sporiji CPU | 911 ms | 797 ms |
| Vrijeme blokiranja glavne niti uz 4× sporiji CPU | 687 ms | 576 ms |

U sva tri profila prijelaz ima jedan lokalni API zahtjev manje. Ovo su medijani malog QA uzorka. Očitavanje izvora u stvarnoj mreži ne ulazi u usporedbu.

# GPS-20261210-nutrition-dock-trends-01

## Promjena

Uklonjen je gornji navigacijski red Moj dan / Trendovi. Donja navigacija Prehrane sada redom prikazuje Moj dan, Trendove, Potrošnju, Kuhinju i Zalihe. Trendovi koriste postojeći hash, a naslov trenutačne stranice ostaje dio sadržaja. Lokalni izbornici Kuhinje i Zaliha ostaju dostupni.

Uključena je odobrena suptilna dorada razmaka i poravnanja dnevnika. Kalorijski prsten, obračun i tokovi unosa koriste postojeće komponente. Na 320 px svih pet oznaka stane u jedan red uz najmanje 44 px visine dodirnih površina.

## Povrat

Prethodno aktivno izdanje je GPS-20261210-diary-readiness-01. U backups/GPS-20261210-nutrition-dock-trends-01 spremljeni su konzistentna kopija baze, izvor, frontend i manifest. Za povrat provjeriti kontrolne zbrojeve prethodnih resursa, atomski vratiti prethodnu ulaznu stranicu i zadržati hashirane datoteke obaju izdanja te aktivnu korisničku bazu. Nakon povrata provjeriti lokalni i Tailscale pristup i evidentirati povrat u Gitu.

## Verifikacija

- Aplikacijske izmjene su u commitu eab8255. Izvor verificiranog paketa je 747404ccc3c3db3a4092b9ea10a460ec13af42da, koji uključuje dvije naknadne izmjene testova. Produkcijski build uspješan. Typecheck 0 pogrešaka i upozorenja.
- Chromium paket pokrio je 290 scenarija. U prvom prolazu 287 je prošlo. Tri scenarija su još očekivala četiri podtabova ili gornju poveznicu Trendovi. Nakon usklađivanja testova sva tri prošla su na istom aplikacijskom buildu u Chromiumu i Firefoxu. Dodatno je prošao 31 ciljani Firefox scenarij, kao i QA provjera nove donje trake u oba preglednika na 320, 390, 768 i 1366 CSS px.
- Lokalna i Tailscale provjera po 104 resursa. Potvrđeni su svih pet podtabova, aktivna stanja, tipkovnica, Back/Forward, osvježavanje, odabrani datum, podsekcije Kuhinje i Zaliha, kalorijski prsten i sva četiri glavna modula. Bez API upisa, HTTP pogrešaka ili pogrešaka stranice tijekom provjere. Prethodno otvoreni tab zadržao je nespremljeni tekst i učitao odgođenu usporedbu.
- SQLite provjera integriteta i stranih ključeva prolazi. Očuvane su sve prethodne nutritivne tablice i ključevi arhive. Zabilježen je jedan Windows transportni reset pri zatvaranju veze (WinError 10054 u asyncio Proactor callbacku). Nema zabilježenog HTTP 5xx ili aplikacijske iznimke. Fizički uređaji ostaju OPEN.

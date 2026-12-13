# Pregled V1 · GPS-20261213-overview-v1-02

Aktivirano 13. prosinca 2026. Provjera obje adrese završila je u 09:44 po vremenu Zagreba. Kod je u commitu `1e71efe86a4dea45f8b8926d79124af9b1852369`, a prethodno izdanje je [GPS-20261213-overview-v1-01](../GPS-20261213-overview-v1-01/ACTIVATION.md). Produkcijska grana je `master`. Prateća dokumentacija i manifest imaju zaseban commit.

## Što se promijenilo

- Runna izvještaj s izvedbom više se ne ubraja kao dodatni termin u prepoznatim formatima. Usporedba čuva izvorni plan i podrijetlo cilja. Sačuvane su odvojene stvarne aktivnosti i revizije. Za dio starijih planova moguće je nadopuniti upute. Stara predmemorija ne daje nepouzdan zbroj rasporeda kad u njemu prepoznamo izvještaj.
- Dnevnik ostaje dostupan uz provjeru veze. Tijek dana u početku prikazuje zadnju izmjerenu vrijednost i vrijeme svake serije, a ručni odabir uspoređuje serije u zajedničkom trenutku.

## Provjera izdanja

- Završna provjera Sveltea prošla je bez pogrešaka i upozorenja. Izgradnja je uspješna uz upozorenje o veličini izlaznih paketa. Prošlo je 522 Python testa. Za Pregled i povezane funkcije prošlo je 98 ciljanih provjera u Chromiumu i po 40 u Firefoxu i WebKitu. Aktiviran je izravno testirani paket iz izdvojene izgradnje. Za svaku datoteku provjerena je kontrolna suma SHA-256.
- Prije aktivacije provjerene su lokalna i udaljena grana, aktivni proces, prethodni paket, ovisnosti i kontrolne sume. Izrađene su zasebne lokalne sigurnosne kopije stare i nove izgradnje, izvornog koda i aktivne SQLite baze. Izvorne datoteke koje postoje samo u produkciji su očuvane.
- Nakon pokretanja poslužitelja provjereni su zdravlje, tjedni odgovor, objavljeni ugovor za ručnu odluku i ulazna stranica. Lokalno i preko privatnog HTTPS-a provjerene su po 164 datoteke aktivne verzije i 39 dodatnih datoteka potrebnih prethodnoj verziji. Obje ranije otvorene kartice uspješno su učitale odgođeni modul i novi prikaz nakon osvježavanja.
- SQLite ostaje na verziji 21. Provjere integriteta i stranih ključeva prošle su. Od 52 postojeće tablice samo se `overview_plan_history` razlikovala pri usporedbi nakon aktivacije. Broj redaka nije se promijenio i nema izgubljenih ključeva. U trenutku sigurnosne kopije tablica odluka bila je prazna.
- Provjereni su tjedni od 30. studenoga, 7. prosinca i 14. prosinca. Sva tri imaju poznatu ukupnu planiranu kilometražu. Tjedan od 7. prosinca sada prikazuje sedam umjesto 13 planova.
- Korisničke provjere na aktivnom izdanju obuhvatile su 23 koraka lokalno i 22 kroz privatni HTTPS. U završnim prolazima nema pogrešaka resursa, API-ja i JavaScripta ni pokušanih promjena korisničkih zapisa. Uređaji su emulirani. Snimke i privatne putanje izostavljene su iz objavljenih izvještaja.

[Manifest s kontrolnim sumama](release-manifest.json) · [Rezultati provjera](verification.json) · [Sastav V1](../../PREGLED_V1.md) · [Korisnička revizija](../../PREGLED_V1_REVIZIJA.md) · [Otvoreni zadaci](../../PREGLED_V1_TODO.md)

## Povrat na prethodno izdanje

Za privremeni prikaz starog rasporeda koristi se `/?pregled=klasicni`. Za povrat cijele aplikacije najprije potvrditi da je ovo posljednje aktivno izdanje, da lokalne datoteke nisu mijenjane te da su sigurnosne kopije i prethodni resursi dostupni. Iz produkcijskog korijena postupak povrata na V1-01 pokreće se samo ako je povrat potreban.

```powershell
py -3.14 -B backups/GPS-20261213-overview-v1-02/deploy.py rollback
```

Skripta provjerava inačicu, vraća prethodnu ulaznu stranicu i prethodno postojeće izmijenjene poslužiteljske module te osigurava pokretanje provjerenog zadatka. Novi modul može ostati neaktivan na disku. Aktivna baza ostaje sačuvana, uključujući naknadne unose i oznake povijesti. Stara aplikacija drugačije tumači Runna izvještaje pa se raniji problem može vratiti. Nakon povrata usporediti zdravlje, kalendar i podatke te zasebno uskladiti Git pregledanim commitom.

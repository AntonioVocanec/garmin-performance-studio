# Pulse Ox Acclimation V1.2 · Trening & Load

GPS-20261216-pulse-ox-01 · 16. prosinca 2026. · PRODUCTION_ACTIVE

[Manifest](release-manifest.json) · [Provjere](verification.json) · [Metodologija](../../PULSE_OX.md)

Izvor `1d7d87692b594a05ae21a8e5c0898ff95d1c245e`. Prethodno aktivno izdanje `GPS-20261216-hill-score-01`.

## Aktivacija

Trening & Load → Pulse Ox ili `/#pulse-ox-acclimation`. Otvaranje panela pokreće dohvat `GET /api/pulse-ox?date=YYYY-MM-DD` za odabrani datum. Poslužitelj šalje satne profile zadnjih 28 dana i samo noćne sate za ranije datume. Ako povijest nije dostupna, dnevni podaci ostaju dostupni iz glavnog prikaza. Osobni HTML i izvorni odgovori nisu dio Gita ni distribucije.

## Provjere

Prošlo je 859 Python testova, 14 testova izračuna u Nodeu i 15 scenarija Pulse Ox u Chromiumu, WebKitu i Firefoxu nakon ponavljanja. Svelte provjera bez grešaka i upozorenja. Izgradnja je uspješna uz upozorenje o veličini paketa.

Prošlo je 11 provjera povezanih alata i pomicanja, dvije provjere otvaranja Hill Score i dvije provjere Pregleda V1. Stari scenarij `renders Garmin and Runna overview without browser errors` prekida se prije Treninga jer očekuje `details.ov-more` za Dnevne signale iz isključenog prikaza. Cijeli Playwright paket i fizički mobilni uređaji nisu testirani.

Na lokalnoj i privatnoj HTTPS adresi provjereno je 184 datoteka izdanja i 46 resursa prethodne verzije. Svih 157 ranijih ruta je očuvano. Dodana je jedna ruta. Provjere integriteta i stranih ključeva prošle su uz nepromijenjenu shemu 21. Usporedba svih noćnih rezultata s pregledanom offline verzijom prošla je na obje adrese. Provjereni su i filtri, promjena razdoblja i satni te dnevni prikaz visine.

## Povrat

Provjeriti da nema novijeg izdanja ili lokalnih izmjena izvora. Iz produkcijske mape pokrenuti `py -3.14 -B backups/GPS-20261216-pulse-ox-01/deliver.py rollback`. Skripta vraća prethodnu ulaznu stranicu, `app.py` i `server.py` te ponovno pokreće servis. Povrat izvora u Gitu uskladiti zasebnim pregledom i commitom. Baza se ne vraća.

# Training Readiness V2.0 · Trening & Load

GPS-20261216-readiness-01 · 16. prosinca 2026. · PRODUCTION_ACTIVE

[Manifest](release-manifest.json) · [Provjere](verification.json) · [Metodologija](../../TRAINING_READINESS.md)

Izvor `01266317eee604371108be7f69741dc9286619ef`. Prethodno aktivno izdanje `GPS-20261216-pulse-ox-01`.

## Aktivacija

**Trening & Load → Spremnost** ili `/#training-readiness` otvara **Garmin i Runna**. Istraživanje i Kalendar dijele datum glavnog prikaza. Poslužitelj obnavlja 90 dana spremnosti svakih 30 minuta i pridružuje podatke iz lokalne arhive. Privatna snimka, probni HTML i korisničke vrijednosti ostaju izvan Gita i statičkog paketa.

## Provjera

Prošlo je 865 Python testova prije uključivanja Pulse Ox. Nakon uključivanja prošlo je 13 ciljanih testova spremnosti i sedam Pulse Ox testova. Prošlo je 10 Node testova. Svelte provjera bez grešaka i upozorenja. Izgradnja je uspješna uz upozorenja o veličini paketa i trajanju obrade.

Prošlo je šest provjera navigacije, promjene datuma i osvježavanja u Chromiumu, WebKitu i Firefoxu. WebKit je u prvom prolazu zaobišao simulirane odgovore nakon registracije servisnog radnika. Test sad blokira registraciju. Prošlo je i pet provjera navigacije, pomicanja i Hill Score te dvije provjere aktualnog Pregleda u Chromiumu. Stariji test iz dashboard.spec.ts još očekuje isključeni odjeljak Pregleda `details.ov-more` za `daily-signals` i završava istekom vremena. Cijeli Playwright paket, fizički telefoni i čitači zaslona nisu provjereni.

Prvu je aktivaciju automatski vratila provjera koja je pogrešno čitala Hill Score. Nakon ispravka potvrđena je ruta `/api/analytics/training-readiness` na obje adrese prije zamjene ulazne stranice. Potvrđeno je svih 186 datoteka i 48 prethodnih resursa po adresi, integritet baze i nepromijenjena shema 21. U aktivnoj aplikaciji provjereni su glavni prikaz i oba podtaba na lokalnoj i privatnoj HTTPS adresi.

## Povrat

Provjeriti da nema kasnijeg izdanja ili lokalnih izmjena izvora. U produkcijskoj mapi pokrenuti `py -3.14 -B backups/GPS-20261216-readiness-01/deliver.py rollback`. Skripta vraća prethodnu ulaznu stranicu i app.py te ponovno pokreće servis. Povrat izvora u Gitu uskladiti zasebno. SQLite baza ostaje nepromijenjena.

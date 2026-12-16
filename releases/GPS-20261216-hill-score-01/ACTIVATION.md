# Hill Score V2 · Trening & Load

GPS-20261216-hill-score-01 · 16. prosinca 2026. · PRODUCTION_ACTIVE

[Manifest](release-manifest.json) · [Provjere](verification.json) · [Metodologija](../../HILL_SCORE.md)

Izvor `6f8d91e1c6e9a49e0986d5719a218ffa764b1e07`. Prethodno aktivno izdanje `GPS-20261216-health-status-01`.

## Aktivacija

U Trening & Load otvoriti Hill Score ili `/#hill-score`. Poslužitelj obnavlja 90 dana rezultata u pozadini svakih 30 minuta. Lokalna predmemorija sadrži obrađene sažetke za osobnu analizu uspona. Osobni podaci, spremljena snimka i lokalni HTML s korisnikovim rezultatima izostavljeni su iz Gita i paketa sučelja.

## Provjera

Četiri QA provjere obuhvatile su dohvat i raspored, segmentaciju i puls, stanja pri osvježavanju te navigaciju, tipkovnicu, dodir i veličine zaslona. Ispravljeni su gubitak napretka kod ograničenja dohvata, ponovni pokušaj nakon prekida, tumačenje nepotpunih profila, mjerenje zaustavljanja, vremenska pokrivenost pulsa i odabir aktivnosti istoga dana.

Prošao je 841 Python test prije uključivanja usporednih izdanja. Nakon njihova uključivanja prošle su ciljane provjere za Running Economy, Health Status i Hill Score. Svelte provjera bez grešaka i upozorenja. Izgradnja je uspješna uz upozorenje o veličini paketa. Prošlo je 30 ciljanih scenarija u Chromiumu, WebKitu i Firefoxu te tri provjere pomicanja i navigacije u Chromiumu. Cijeli Playwright paket, fizički mobilni uređaji i čitač zaslona nisu testirani.

Nakon ponovnog pokretanja servisa provjereni su lokalna i privatna HTTPS adresa, 181 datoteka izdanja i 46 resursa iz prethodne verzije na obje adrese. Dodana je ruta `/api/analytics/hill-score`. Provjera integriteta i stranih ključeva prošla je uz nepromijenjenu shemu 21. Prikaz na obje adrese odgovara podacima s Garmin Connecta. Ručno osvježavanje potvrdilo je novi dohvat uz očuvan odabir treninga. Automatski interval provjeren je simulacijom vremena.

## Povrat

Provjeriti da nema novijeg izdanja ili lokalnih izmjena izvora. Iz produkcijske mape pokrenuti `py -3.14 -B backups/GPS-20261216-hill-score-01/deliver.py rollback`. Skripta vraća prethodnu ulaznu stranicu i app.py te ponovno pokreće servis. Povrat izvora u Gitu uskladiti zasebnim pregledom i commitom. Baza se ne vraća.

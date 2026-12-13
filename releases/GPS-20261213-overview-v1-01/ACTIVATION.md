# Pregled V1 · GPS-20261213-overview-v1-01

Aktivirano 13. prosinca 2026. u 09:27 po vremenu Zagreba, iz commita `c431ac7`. Prethodno izdanje bilo je `GPS-20261213-run-purpose-label-01`. Zadani prikaz sadrži osam kartica, uključujući tjedan, Tijek dana i detalje mjerenja. Prehrana ostaje odvojena. Stari raspored dostupan je preko `?pregled=klasicni`.

## Provjera i podaci

- Trenutačna provjera Sveltea prošla je bez dijagnostičkih poruka. Izgradnja je uspješna. Prošlo je 514 Python testova. Prije zadnje dorade povratka fokusa prošao je 501 Chromium test i osam izdvojenih testova Prehrane na zasebnim bazama. Završne datoteke provjerene su s 32 ciljana testa u Chromiumu i po 31 u Firefoxu i WebKitu. Korišteni su emulirani zasloni.
- Napravljena je sigurnosna kopija aktivne baze pomoću SQLite backup API-ja i provjerena je njezina kontrolna suma. Tri nove tablice čuvaju pokrivenost i povijest planova i odluka. Svih 49 prethodnih tablica prošlo je usporedbu bez razlika pri aktivaciji. Verzija SQLite sheme ostala je 21. Integritet i strani ključevi su uredni.
- Na lokalnoj i privatnoj Tailscale adresi provjereno je po 164 novih i 41 prethodna resursa. Obje ranije otvorene kartice nastavile su raditi. Zdravlje poslužitelja, tjedni GET i objava ugovora POST za veze provjereni su bez upisa korisničkih odluka. [Manifest](release-manifest.json) i [provjere](verification.json) sadrže kontrolne sume i rezultate.

## Naknadni pregled

Na stvarnim podacima prepoznat je dvostruki prikaz starog plana i naknadnog Runna sažetka, izostanak brzog gumba dnevnika pri provjeri veze te različito vrijeme zadnjih uzoraka pri otvaranju grafa. Zabilježeni su za korekciju V1. U korisničkoj provjeri nije poslan nijedan upis dnevnika, RPE-a ili veze.

## Povrat

Samo dok je ovo izdanje aktivno i nakon provjere lokalnih izmjena pokrenuti `py -3.14 -B backups/GPS-20261213-overview-v1-01/deploy.py rollback` iz produkcijskog korijena. Provjerena skripta vraća prethodnu ulaznu stranicu i prethodno postojeće promijenjene Python module te ponovno pokreće provjereni zadatak. Aktivna baza i novi zapisi ostaju sačuvani. Git se usklađuje zasebnim pregledanim commitom.

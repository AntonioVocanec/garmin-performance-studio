# Usporedbe · Splitovi i struktura

GPS-20261217-running-comparison-splits-01 · DEPLOYED & VERIFIED · 2026-12-17T13:39:37+01:00

Prethodno izdanje `GPS-20261217-run-analysis-matching-01` na `212e19c17ec0cb4d983b2b6cd690b573d08942d9`. Implementacija `094f6696e1bbbe684713a218f84746ce7e222631`. SHA-256 manifesta `d9a475f5f9f49dff1b0759928cb80d33efb000579b7d9c6580a3d7b4522353f6`.

## Opseg

Ručna usporedba prikazivala je ukupne metrike i vremenski graf. Uz odabrani par sada prikazuje stvarne dionice iz postojećeg run-review i pune kilometre iz run-duel. Prvo trčanje ostaje A. Kod više od dva odabrana trčanja B se može promijeniti. Usporedba svih aktivnosti ostaje ispod prikaza para. Gumb za usporedbu prati zadnji odabir, a rezultat nakon učitavanja prima fokus.

Dionice se poravnavaju samo kad su broj i redoslijed vrsta jednaki. To ne potvrđuje jednaku duljinu ili uvjete. Prikazane su udaljenosti, trajanja, tempo, puls i razlike B − A. Tempo rada računa se iz zbroja trajanja i udaljenosti radnih dionica. Ako se strukture razlikuju, prikazuju se zasebno. Nedostupni podaci ne postaju nule. Kilometarske razlike poštuju procjenu usporedivosti poslužitelja.

Nema promjene koda Analize trčanja, drugih zaštićenih alata, poslužitelja ili baze. Prethodna aktivacija prepoznavanja zadatka i dionica ostaje u povijesti. Nije bilo restarta. Svi raniji resursi osim zamijenjene ulazne stranice zadržani su.

## Provjera i ograničenja

[Rezultati](verification.json) obuhvaćaju 51 ciljanu provjeru na konačnoj osnovi. U ranijem izvođenju WebKit je povremeno padao u otvaranju povijesti trčanja i na prethodnoj osnovi. Završna serija prošla je u sva tri preglednika. U šest scenarija prije i šest nakon aktivacije uspoređeni su prikazani tempo i puls sa stvarnim zapisima para. Upotrijebljeni su stvarni odgovori za usporedbu, dionice i kilometre, uz izdvojeni izbor aktivnosti i simulirane ostale podatke. Na aktivnom sučelju provjereno je otvaranje svih 15 stavki na dvije širine u tri preglednika. Nisu testirani fizički uređaji ni cijeli regresijski skup.

## Povrat

Lokalni paket `backups/GPS-20261217-running-comparison-splits-01` sadrži prethodne izvore, lokalni dodatak, oba frontenda i prethodni manifest. Nakon zasebnog odobrenja povrata potvrditi aktivno izdanje i otiske iz [manifesta](release-manifest.json). Pokrenuti `py -3.14 backups/GPS-20261217-running-comparison-splits-01/restore-index.py` iz glavne kopije za atomsku obnovu ulazne stranice nakon provjere prethodnih resursa. Provjeriti obje adrese te uskladiti Git obrnutim commitom implementacije i evidentirati povrat. Baza ostaje netaknuta.

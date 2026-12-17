# Trening & Load V3 · GPS-20261217-training-load-v3-01

17. prosinca 2026. · DEPLOYED & VERIFIED · `f2f30947bfa6a30d4169ce923c0d4ac304b036c6`

[Manifest](release-manifest.json) · [Rezultati](verification.json) · [Prethodno izdanje](../GPS-20261217-run-analysis-v2-01/ACTIVATION.md)

## Opseg i integritet

Zajedničko sučelje Trening & Load koristi produkcijsku osnovu `a9a321a21c5f1e3a9246e38215190340a66b79ed`. Šest zaštićenih sekcija i napomena ostaje cjelovito. Izvori njihovih pojedinačnih implementacija provjereni su prema prethodnim manifestima. Zajedničke datoteke koje se mijenjaju navedene su u `verification.json`. Lokalni dodatak za Prehranu ostaje izvan Gita.

Dodan je GET `/api/analytics/training-log` za povijest aktivnosti i opterećenja. Oba pristupa aplikaciji vraćaju istu OpenAPI specifikaciju sa 162 putanje i 188 operacija. Očuvane su sve postojeće operacije i modeli. Poslužitelj je ponovno pokrenut prije zamjene ulaznog HTML-a. Nema migracije baze. SQLite 21 prošao je provjeru integriteta i stranih ključeva. Uspoređene su 53 tablice bez razlike u sadržaju.

Na svakoj su adresi provjereni SHA-256 svih 187 aktivnih datoteka i 53 resursa dostupnih samo u prethodnom paketu. Lokalna mapa `backups/GPS-20261217-training-load-v3-01/` sadrži oba paketa, arhivu izvora, prethodnu ulaznu stranicu, prethodni `app.py`, lokalni dodatak i kontrolne zbrojeve.

## Rezultati QA

[Upute za korištenje i granice 13 alata](../../TRAINING_LOAD_V3.md)

- Python 910/910, Node 43/43, provjera Sveltea bez pogrešaka i upozorenja. Chromium je prošao odabir od 186 scenarija i zasebno četiri scenarija V3. Dva su zajednička, ukupno 188 različitih. Firefox i WebKit prošli su dodatnih 106 provjera.
- Četiri neovisna QA scenarija obuhvatila su 6 provjera Runna rasporeda, 18 odabira aktivnosti i povrataka, 48 provjera podataka i 27 provjera navigacije. Ukupno je prošlo 99/99. Provjere prijelaza širine i visine prošle su dodatnih 6/6.
- Pregled V1, svih 13 alata, Prehrana, Laboratorij i izravne poveznice prošli su 138/138 provjera na 390 i 1366 px s izoliranim podacima. U WebKitu je zasebno prošla i provjera s tipkovnicom. Na lokalnom poslužitelju simuliran je prijelaz s prethodne verzije na V3, povrat pa ponovna nadogradnja u tri preglednika. Aktivni service worker nije spremio API odgovore.
- U produkciji su uspoređene aktivnosti i oznake pokrivenosti s lokalnom arhivom. U odvojenom pregledniku učitane su aktivne statičke datoteke sa stvarnim odgovorima za zapisnik aktivnosti i Runna tjedan na 390 i 1440 px. Provjereni su broj redaka plana, otvaranje treninga i popis aktivnosti. Ostali odgovori bili su izolirani. Nije bilo slanja obrazaca ni prisilne sinkronizacije.
- Rezultati serija nisu zbroj jedinstvenih testova kroz sve skupove. Nisu korišteni fizički uređaji ni čitač ekrana.

## Ograničenja automatizacije i predaja

1. Dva scenarija u `tests/e2e/analytics.spec.ts` traže kontrole stare navigacije za Usporedbe i Tjedni osvrt. Nisu uključeni u navedenih 186. Iste provjere ishoda prolaze kroz navigaciju V3 u `tests/e2e/training-load-v3.spec.ts`. Izvorna zajednička datoteka zadržana je prema manifestu Analize trčanja.
2. U dodatnom odabiru provjera Pregleda rezultat je 7/9 na oba izdanja. Dva slučaja iz `overview-run-analysis.spec.ts` ne otvaraju sklopljene dijelove Pregleda. Izolirana kopija s otvorenim odjeljcima i provjerom RPE-a u postojećem zaglavlju V2 umjesto uz osjećaj prošla je sva tri scenarija te datoteke.
3. Brzi odabir drugog trčanja B pa Enter u `run-duel.spec.ts` povremeno ne prikaže gumb za provjeru vjetra. Usporedna provjera na prethodnom izdanju imala je četiri neuspjela od 24 paralelna ponavljanja. Završna serija V3 je prošla. Izvornom razgovoru Analize trčanja predaje se provjera uzroka i sinkronizacija testova.
4. U paralelnom WebKitu automatski klik ponekad je promašio izvanekransku kontrolu ili zahvatio točku grafa umjesto istoimenog retka. Konačni scenariji ciljaju konkretan redak, pomiču kontrolu u vidljivo područje i provjeravaju odabir, položaj i fokus. Pri povratku u Usporedbe V3 dodatno provjerava vidljivost fokusiranog retka nakon promjene rasporeda.

## Povrat na GPS-20261217-run-analysis-v2-01

Provjeriti da je aktivno upravo ovo izdanje, da nema kasnijih izmjena i da SHA-256 skripti `deliver.py` i `restart.ps1` odgovaraju manifestu. Samo za odobreni povrat iz glavne kopije pokrenuti

```powershell
py -3.14 -X utf8 -B backups/GPS-20261217-training-load-v3-01/deliver.py rollback
```

Skripta vraća prethodni HTML i `app.py`, pokreće provjereni poslužitelj te uspoređuje prethodni API i statičke datoteke na obje adrese. Novi pomoćni modul ostaje izvan aktivne putanje. Povrat ne zamjenjuje korisničku bazu. Usklađivanje izvora s Gitom zahtijeva zaseban revert.

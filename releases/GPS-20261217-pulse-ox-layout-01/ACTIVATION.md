# Pulse Ox Acclimation V1.2 · GPS-20261217-pulse-ox-layout-01

17. prosinca 2026. · DEPLOYED & VERIFIED · `a62f664c1bbeff69343f7109f4e7018c8daf936a`

[Manifest](release-manifest.json) · [Rezultati](verification.json) · [Prethodno izdanje](../GPS-20261217-running-economy-v2-02/ACTIVATION.md)

## Popravak

Zajednički stil `.overview` dijelio je sažetak Visinske prilagodbe u tri stupca. Zbog toga su sva četiri pokazatelja završila u srednjoj trećini kartice. U `frontend/src/pulseOx/Personal.svelte` lokalna klasa `.ox-summary` uklanja tu koliziju. Naslov, pokazatelji, odabrano jutro i filtar imaju zasebne retke. Svaki broj ostaje uz jedinicu. Do širine spremnika od 370 px vrijednosti su poravnate desno uz opise, do 800 px prikazane su u dva stupca, a iznad toga u četiri.

Četiri neovisna QA agenta ocijenila su po 15 snimki na sintetičkim podacima, na 320, 390, 768, 1366 i 1920 px. Prag od 80 % zahtijevao je sva četiri glasa. Sva četiri agenta ocijenila su A (razdjelnici) i B (obojene kartice) boljima od izvornika. Sva četiri odabrala su A. Na obje mobilne širine odabir jutra u A nalazi se 73 px više nego u B. SHA-256 snimki konačnog builda podudara se sa snimkama A na svih pet širina.

## Provjera i aktivacija

Novi test u `tests/e2e/pulse-ox.spec.ts` reproducirao je kvar na prethodnom buildu pri 768 px. Provjerava iskorištenu širinu, položaj odabranog jutra te prijelom i prelijevanje vrijednosti na osam širina od 320 do 1920 px. Prošlo je 210 Playwright testova u Chromiumu, Firefoxu i WebKitu za Pulse Ox, Hill Score, Health Status, Training Readiness i Running Economy, 7 ciljanih Python i 15 Node testova. Prošli su `pnpm check` i `pnpm build`. Mobilna provjera provedena je u preglednicima bez fizičkog telefona.

Aktivacija je nastavak commita `35c83e37`. Nema izmjena zajedničkih stilova, drugih alata, dohvata, izračuna ili API-ja. Na obje produkcijske adrese provjereno je 189 datoteka prema SHA-256 i očuvan skup od 161 API putanje. Produkcijski Chromium provjerio je isti prikaz prije i nakon izmjene. Pri 1366 px test rasporeda na starom izdanju nije prošao. Nakon aktivacije prošao je na 1366 i 390 px. Tijekom aktivacije sve 53 tablice ostale su identične. I nakon učitavanja aplikacije sve tablice ostale su identične. Poslužitelj nije ponovno pokretan.

## Povrat na Running Economy V2

Provjeriti da je aktivno upravo ovo izdanje i da SHA-256 skripte odgovara manifestu. Iz glavne kopije pokrenuti

```powershell
py -3.14 -B backups/GPS-20261217-pulse-ox-layout-01/deliver.py rollback
```

Lokalni paket sadrži prethodni HTML, izvor, oba builda i kontrolne zbrojeve. Skripta vraća prethodni ulazni HTML i provjerava posluživanje obiju adresa bez upisa u bazu. Trajni povrat izvora traži zaseban Git revert. Povrat nije izvođen na produkciji.

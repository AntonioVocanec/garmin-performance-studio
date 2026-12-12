# AI zamjena sastojka u spremljenom receptu

Izdanje **GPS-20261212-recipe-substitution-01** aktivirano je 12. prosinca 2026. oko 11:25 po zagrebačkom vremenu, iz revizije `5f26a7b`. Prethodno izdanje bilo je [GPS-20261212-stock-grid-01](../GPS-20261212-stock-grid-01/ACTIVATION.md).

U izborniku „Uredi recept” gumb „Pronađi zamjenu” otvara isti dijalog kao u AI receptima. Korisnik odabire sastojak, po želji upisuje naputak te pregledava količine i promjene pripreme. Zamjenu može poništiti prije spremanja nove verzije.

## Provjere

- Prošlo je 320 Python testova, 100 ciljanih Chromium scenarija, osam u Firefoxu i tri nova u WebKitu. Svelte provjera i Vite build prošli su. Vanjski AI odgovori bili su simulirani.
- Poslužitelj je ponovno pokrenut. Na lokalnoj adresi i preko Tailscalea potvrđeni su zdravstveni status, validacija nove rute i SHA-256 svih 116 datoteka izdanja.
- Na aktivnom produkcijskom sučelju prošla su tri Chromium scenarija sa sintetičkim API odgovorima. Pokrili su širine 390 i 1366 px, generiranje i primjenu zamjene, poništavanje te ručno povezivanje deklaracije.
- Shema baze je ista. Lokalna mapa `backups/GPS-20261212-recipe-substitution-01` sadrži prethodni i aktivirani statički paket te prethodne izvore.

[Manifest](release-manifest.json) · [Rezultati produkcijskih provjera](verification.json)

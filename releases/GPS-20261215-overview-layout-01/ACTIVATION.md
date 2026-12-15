# Raspored Pregleda na računalu

**GPS-20261215-overview-layout-01** · 15. prosinca 2026.

[Manifest](release-manifest.json) · [Provjere](verification.json) · [Korisnička revizija](../../PREGLED_V1_REVIZIJA.md)

Izvor `e4db2236abb59ca3ad4c9860943a05f0cbfdaded`. Prethodno aktivno izdanje `GPS-20261215-run-panel-02`.

Nakon triju neovisnih dizajnerskih analiza četvrti je agent odabrao prilagodljiv završetak s dvije, tri ili četiri kartice uz Tijek dana. Odluka se temelji na simulaciji korisničke perspektive i provjeri izmjerenih visina. Mobilni profil i korisničke postavke ostali su sačuvani.

Prošlo je 80 ciljanih Playwright testova u Chromiumu i po 20 u Firefoxu i WebKitu. Test fokusa prilagođen je nakon potvrde da WebKit zadano preskače izvorne poveznice tipkom Tab. U tom je pregledniku provjereno zadržavanje fokusa na programski fokusiranoj poveznici i povratak tipkama Shift i Tab. Chromium i Firefox provjerili su oba smjera tipkovnicom. Prošli su provjera Sveltea i izgradnja, uz postojeće upozorenje o veličini paketa.

Lokalno i preko privatnog HTTPS-a potvrđene su kontrolne vrijednosti 167 aktivnih datoteka i 41 datoteke prethodnog izdanja. Ranije otvorene kartice s oglednim API odgovorima nastavile su raditi. Zadržano je 149 API ruta, bez ponovnog pokretanja servisa ili izmjena sheme. SQLite provjere su uredne. Mobilne provjere uključile su emulaciju iPhonea 13 i Pixela 5. Na pet provjerenih prikaza axe-core nije prijavio kršenja provjerenih pravila. Fizički uređaji nisu provjereni.

## Povrat prethodnog prikaza

Provjeriti da je ovo zadnje aktivno izdanje i da nema novih lokalnih promjena. Iz produkcijske mape pokrenuti

```powershell
py -3.14 -B backups/GPS-20261215-overview-layout-01/deliver.py rollback
```

Skripta vraća prethodnu ulaznu stranicu i provjerava datoteke. Povrat izvornog koda uskladiti zasebnim Git commitom.

# Training Readiness V2 · GPS-20261217-readiness-v2-02

17. prosinca 2026. · DEPLOYED & VERIFIED · implementacija `9a496d300408c2a750aa620b661bea9bdd2d5e5f`

Izravni prethodnik je `GPS-20261216-pulse-ox-v12-02` na `d13d7fcde12bf36e6feba83d79bbae50393001bd`. Provjereni su završni izvještaji, Git povijest, kontrolni zbrojevi izvora i aktivno sučelje na obje adrese.

| Sačuvani alat | Izdanje | Implementacija | Potvrda | Datoteke provjerene prema manifestu |
|---|---|---|---|---|
| Hill Score V2 | [GPS-20261216-hill-score-v2-02](../GPS-20261216-hill-score-v2-02/) | `238c907c` | `c3ea24ad` | 13 |
| Health Status V2 | [GPS-20261216-health-status-v2-02](../GPS-20261216-health-status-v2-02/) | `71da871f` | `1b96fcee` | 6 |
| Pulse Ox Acclimation V1.2 | [GPS-20261216-pulse-ox-v12-02](../GPS-20261216-pulse-ox-v12-02/) | `cbc84f5a` | `d13d7fcd` | 11 |

## Opseg

[Upute za alat](../../TRAINING_READINESS.md) opisuju Garmin i Runna, Istraživanje, Kalendar i izradu samostalnog HTML-a. [Manifest](release-manifest.json) navodi 11 promijenjenih izvora, testova i dokumenata te SHA-256 datoteka izdanja. Sačuvani su navigacija, identifikatori, zaštite, Pregled V1, Nutrition Intelligence V6 i ostali moduli. Sve 23 lokalne datoteke izvan Gita u produkciji ostale su nepromijenjene. Zajednički redizajn Trening & Load V2, privatne snimke i offline paketi nisu objavljeni.

Zadnje očitanje vodi na stvarni zapis i kada je krajnji dan prazan. Odabrano vrijeme više ne ovisi samo o položaju u popisu kad se pri osvježavanju pojavi ranije očitanje. Istraživanje razlikuje jutarnje podatke od odabranog zapisa, a kalendar razlikuje više buđenja i dane bez mjerenja. Neizvršeni planovi nemaju pripisanu izvedbu. Nepotpuna snimka ne zamjenjuje posljednju ispravnu. Garminove procjene, izvori, API, sinkronizacija i predmemorija ostaju isti.

## Provjere

- [Rezultati](verification.json) obuhvaćaju 902 Python testa i 35 Node testova. Prije testova HTML-a izgrađena je sintetička datoteka. U privatnom izvozu bez mreže provjereno je 78 kombinacija istraživanja u svakom od tri preglednika. Prošli su `pnpm check` bez dijagnostike i `pnpm build` uz postojeću obavijest o velikim paketima.
- Izolirani Playwright obuhvatio je 165 prolaza ostalih alata i 24 završna prolaza Spremnosti u Chromiumu, Firefoxu i WebKitu. Širine Spremnosti bile su 320, 390, 768, 1366 i 1920 px. U prvoj izvedbi sedam provjera Spremnosti nije prošlo. Test sada provjerava zasebno vrijeme umjesto cijelog retka, čeka prikaz aplikacije i pomiče dan u sredinu panela uz smanjene animacije. Zadržane su provjere vidljivosti i klika. Dva dodatna ponavljanja u WebKitu dala su 16 prolaza. Zajednička navigacija ostala je ista.
- Provjereni su navigacija, izravna poveznica i ponovno učitavanje, promjena glavnog datuma uz lokalni datum i očitanje, više buđenja, planovi bez izvedbe, nedostupni podaci, automatsko i ručno osvježavanje. Testovi s promjenama podataka koristili su izdvojeno okruženje.
- Prije i nakon aktivacije otvorena je produkcija preko lokalne adrese i Tailscale HTTPS-a u Chromiumu na 1366 i 390 px. Prije prijelaza provjeren je i kandidat s produkcijskim API-jem. Nakon prijelaza provjereni su povratak na Pregled, Hill Score → Spremnost → Hill Score, Spremnost → Health Status → Pulse Ox → Spremnost, sva tri prikaza, izbor očitanja, šest čimbenika, 90 dana, zadnji zapis i broj nadolazećih treninga prema odgovoru API-ja. Otvoreni su Running Economy, Analiza trčanja, Prehrana i Laboratorij. Nije bilo JavaScript iznimaka, HTTP grešaka ni zahtjeva za pisanje prema aplikaciji.
- Na obje adrese provjereno je svih 189 datoteka prije i nakon, dodatne 52 datoteke prethodnog izdanja te jednak skup od 161 API rute. Provjere integriteta i stranih ključeva prošle su. Sadržaj 53 tablice bio je jednak prije i poslije aktivacije te nakon provjere preglednikom. Poslužitelj nije restartan.

Nisu ispitani fizički uređaji, čitač zaslona ni svi scenariji ostalih modula. Produkcijska provjera koristila je novu sesiju s blokiranim service workerom i zabranjenim pisanjem.

## Povrat na Pulse Ox V1.2

Prije povrata potvrditi da je aktivno ovo izdanje i da SHA-256 lokalne skripte odgovara polju `rollbackScriptSha256` u manifestu. Iz glavne kopije pokrenuti

```powershell
py -3.14 -B backups/GPS-20261217-readiness-v2-02/deliver.py rollback
```

Lokalna sigurnosna kopija sadrži provjerene pakete prije i poslije, prethodni izvor, prethodni manifest, početni HTML i razliku izvora. Pri objavi dodane su samo nove datoteke u assets, a početni HTML zamijenjen je atomski na kraju. Skripta za povrat provjerava prethodni paket i zadržane datoteke, vraća ulazni HTML i provjerava posluživanje na obje adrese. Ne dira korisničke zapise. Trajni povrat izvora traži zaseban Git revert implementacije. Povrat nije pokrenut na aktivnom sustavu.

# Garmin Performance Studio

Garmin Performance Studio je lokalna web-aplikacija za pregled zdravlja, treninga, oporavka i prehrane. Spaja dostupne Garminove podatke, opcionalni Runna kalendar i osobne zapise u sučelje prilagođeno računalu i mobitelu.

## Što aplikacija nudi

- [**Pregled V1.1**](PREGLED_V1.md) prikazuje dnevni sažetak, plan i izvedbu, kalendar, oporavak, prognozu i procijenjeni gubitak znojem iz Garminovih aktivnosti. [Revizija](PREGLED_V1_REVIZIJA.md) i [zadaci](PREGLED_V1_TODO.md) prate aktualno izdanje.
- **Trening & Load** prikazuje aktivnosti, opterećenje, kalendar, trendove i detalje odabranih aktivnosti.
- [**Health Status**](HEALTH_STATUS.md) u kartici Trening & Load prikazuje pet noćnih pokazatelja, osobne granice i odstupanja iz Garmin Connecta. Dok je alat otvoren, najnoviji se tjedan provjerava svakih pet minuta.
- **Prehrana** povezuje dnevnik, recepte, planiranje obroka, pripremu, zalihe i kupovinu. USDA pretraga i AI prijedlozi recepata opcionalni su.
- **Laboratorij** sadrži nalaze, EKG i analizu učitanih nalaza uz potvrdu.

Dostupnost pojedinih Garminovih metrika ovisi o uređaju, računu i izvoru podataka. Lokalni dnevnik prehrane i planiranje obroka dostupni su i bez Garminove veze.

## Zahtjevi

- Python 3.14 i ovisnosti iz `requirements.txt`.
- Node.js i pnpm za frontend.
- Garmin Personal API pristup za podržane Garminove podatke. Za neke napredne metrike potrebna je postojeća lokalna Garmin Connect sesija.
- Po želji, Runna iCalendar URL, USDA API ključ ili OpenAI API ključ za odgovarajuće integracije.

## Pokretanje

U PowerShellu iz korijena projekta instaliraj ovisnosti i izradi frontend.

```powershell
py -3.14 -m pip install -r requirements.txt
pnpm install --frozen-lockfile
pnpm build
```

Kopiraj `.env.example` u `.env.local` i lokalno unesi vrijednosti za integracije koje želiš koristiti. Ako već imaš konfiguriran `.env` ili `.env.local`, zadrži ga i uredi samo potrebne postavke.

```powershell
py -3.14 server.py
```

Otvori [http://127.0.0.1:8787](http://127.0.0.1:8787). Interaktivna dokumentacija lokalnog API-ja dostupna je na [http://127.0.0.1:8787/api/docs](http://127.0.0.1:8787/api/docs).

Za pristup s mobitela u istom Tailscale tailnetu pokreni aplikaciju, a zatim `./scripts/start-tailscale-serve.ps1`. Povezani uređaj koristi HTTPS adresu koju prikaže Tailscale. Detaljne upute nalaze se u [vodiču za pokretanje](README-GARMIN-DASHBOARD.md#mobitel-i-pwa).

## Podaci i konfiguracija

Osobni zapisi spremaju se u lokalnu SQLite bazu. Aplikacija izrađuje sigurnosnu kopiju pri pokretanju i zatim svakih 24 sata, a ručna kopija može se izraditi naredbom `py -3.14 server.py backup`.

Ključeve, privatni Runna URL i Garminovu sesiju čuvaj u lokalnoj konfiguraciji. `.env`, baza, sigurnosne kopije i lokalni build isključeni su iz Gita. AI funkcije zahtijevaju konfiguriran ključ, a slanje podataka zahtijeva potvrdu u aplikaciji.

## Razvoj i provjera

```powershell
py -3.14 -m unittest discover -s tests -p "test_*.py"
pnpm check
pnpm build
pnpm test:e2e
```

Playwright koristi izdvojenu testnu bazu i port 8878. Za prvi pokret pregledničkih testova može biti potrebna instalacija Chromiuma naredbom `pnpm exec playwright install chromium`.

## Dokumentacija i struktura

- [Detaljni vodič](README-GARMIN-DASHBOARD.md) opisuje izvore, konfiguraciju, mobilni pristup i poslovna pravila.
- [Plan razvoja](ROADMAP.md) prati provedene i preostale faze.
- [Povijest izdanja](RELEASES.md) povezuje manifest i provjere pojedinih izdanja.
- `app.py`, `server.py`, `nutrition/` i `studio_analytics/` čine serverski dio. `frontend/` i `public/` sadrže sučelje i PWA resurse. Testovi su u `tests/`.

Sučelje koristi Svelte 5, TypeScript i Apache ECharts. Serverski dio koristi Python, FastAPI, Pydantic i SQLite.


## MCP kao primarni izvor podataka (24.12.2026.)

Zasebni V2 alat za dopunu aktivnosti je uklonjen iz ovog kandidata: ne pokrece se, nema upravljackih ruta ni zasebnih kontrola. Povijesne aktivnosti, arhive i stari sigurnosni zapisi ostaju sacuvani. Stare samostalne V2 skripte ne pokretati.

Razvojno pravilo: postojeci lokalni Garmin MCP prvi je izvor, postojeci Garmin Personal API kljuc rezervni izvor. Dohvacene potvrdene podatke spremati lokalno; korisnik ne pokrece dodatne skripte. MCP-om su provjereni sazetak aktivnosti (RPE i osjecaj za cijelu aktivnost), obicni splitovi, tipizirana izmjerena struktura intervalnog treninga, datirani VO2 Max i detaljni san s mjerljivim HRV, pulsom, disanjem, SpO2 i odstupanjem temperature koze. Lokalna automatska pokrivenost svih alata nije jos potvrdena; ocuvati postojecu arhivu, identitet i ogranicenja izvora, ne stvarati izmisljene vrijednosti ili zaobilaziti odbijen zahtjev.

Graf zavrsava posljednjim datumom za koji izvor vraca valjanu vrijednost; MCP vrijednost s oznakom carried_forward prikazuje se na tocno vracenom datumu. Ne prikazivati zavrsni prazni dan, ne stvarati lokalno prenesene tocke. Unutarnje rupe povezuje linija izmedju stvarnih tocaka, bez izmisljanja mjerenja ili poveznica na aktivnosti. Running Economy ostaje primjer postojećeg ponasanja.

### Prvi provjereni MCP raspored i lokalna pohrana (razvojni kandidat)

Postojeći lokalni MCP, kada je već konfiguriran u Studiju, automatski koristi zajednički raspored. Ne uvodi se V2 proces, nova prijava, nova korisnička postavka niti zaseban servis. Prvi automatski ciklus čeka deset minuta; ručni gumb u Pregledu ili Prehrani šalje jedan POST u isti red. Provjera stanja (`GET /api/source-refresh`) ne pokreće dohvat. Ciklus ne obilazi odbijen zahtjev i ne nadoknađuje propuštene termine u navali.

Registrirano je šest početnih izvora: dnevna energija iz sažetka, puls u mirovanju i vremenska serija pulsa, detalji sna i izričito datirani noćni HRV, koraci, stres i Body Battery kada odgovor sadržava njihove stvarne uzorke te trkački VO₂ Max iz zasebnoga izvještaja. Svaka publikacija zahtijeva potvrđeni identitet pripadajućeg profila, točan datum i važeću generaciju postojeće sesije. Trajni lokalni zapisi čuvaju izvor i vrijeme stvarnoga dohvata; prazno nije nula. U ovom paketu samo potpuni, istodatumski ugovori koraka i pulsa automatski prelaze na pasivno lokalno čitanje kada su već spremljeni. Preostali nepokriveni ili nepotpuni ugovori (uključujući višednevne arhive, puni sažetak, napredne metrike i detalje aktivnosti) zadržavaju postojeći put dok lokalni prikaz ne bude dokazano potpun. To još nije potpuno uklanjanje svih mrežnih dohvata pri otvaranju aplikacije.

VO₂ Max prikaz preuzima izričito vraćene datirane točke, uključujući stvarni carried_forward, pod zasebnim lokalnim vlasničkim zapisom. Ne nadopunjava se kraj grafa, ne izmišlja se aktivnost i ne prepisuje se izvorna arhiva. Privatna dnevna arhiva i VO₂ zapis ulaze u postojeću prateću sigurnosnu kopiju samo uz ispravnu pripadnost; neispravna ili nepotpuna dnevna kopija nema manifest i ne smatra se spremnom za obnovu. Obnova je izričit izvanmrežni postupak, ne korisničko brisanje. Svi rezultati ovog razvojnog paketa zasad su iz izoliranih sintetičkih provjera; status produkcijske aktivacije zasebno evidentirati nakon stvarne provjere.

### Drugi provjereni MCP paket (razvojni kandidat, nije aktiviran)

Nakon prvog paketa zajednički raspored ima 13 registriranih poslova: dnevni sažetak, puls, san/noćni HRV, koraci, stres/Body Battery, dovršeni prethodni dan, VO₂ Max, vaganja, Hill Score, dnevni Pulse Ox, izvorne ocjene Training Readinessa, recentne aktivnosti i izvorni dnevni Running Tolerance. To su poslovi, ne broj svih fizičkih Garmin HTTP zahtjeva. Raspored je serijski, bez novog procesa i bez V2. Svi zadržavaju provjeru istog vlasnika/generacije i središnju zaštitu od odbijanja; za aktivnosti vrijedi i postojeća minimalna razmaknutost 337,5 s te najviše 256 logičkih termina u UTC danu, uz očuvanje starog brojača. Nepostojeći ili nečitljivi opcionalni potvrđeni Hill/VO₂ paket preskače se bez mrežnog dohvata; pogrešan vlasnik zaustavlja. Ne stvara se nova prazna izvorna arhiva.

U konfiguriranom lokalnom MCP režimu osam registriranih dnevnih obitelji čita potvrđene lokalne DTO-ove i pri `force` GET-u; nedostajući podaci ostaju nedostupni, bez automatskog novog dohvata. Prehrana čita lokalnu energiju, dnevne ciljeve, vaganja i aktivnosti, uz izričito označene prethodno spremljene dovršene vrijednosti. Povijesne neoznačene zdravstvene skalare prikazuje se samo u postojećem privatnom jednoprofilnom ugovoru, nakon potvrde bindinga i datuma, izvan statističkih izračuna. Novo spremljene aktivnosti i intervali čitaju se lokalno; RPE/osjećaj iz MCP-a ostaju u zasebnom vlasničkom zapisu, ne upisuju se u staru SQL tablicu bez oznake profila. Ručni i povijesni zapisi ostaju nepromijenjeni.

Granice: cjelovite ranije nepotvrđeno pohranjene serije, Health Status osobni rasponi, potpuni Pulse Ox i Readiness izvještaji, Running Tolerance izvorne precizne jedinice, puni Endurance/Load Focus/Acute/Chronic/Training Status, ECG, Health GraphQL i nepohranjeni bogati detalji aktivnosti nisu dokazano u cijelosti lokalni. Pulse Ox, Readiness i Running Tolerance imaju nove odvojene, mjerljive izvorne podskupove, ali nisu zamjena za postojeće bogate alate. Za ranije nepohranjene podatke potrebna je dopuštena početna provjera izvora; ne izmišljaju se nule, procjene, datumi ili potpuna pokrivenost. Prikaz starog valjanog zapisa ostaje gdje je postojeći ugovor to dopušta. Ovaj paket još ne ukida sve postojeće vanjske zahtjeve.

Dnevni, težinski, posebni zdravstveni i tolerance zapisi imaju odvojene kompatibilne namespaceove/manifeste u postojećoj sigurnosnoj kopiji. Stara verzija i dalje može čitati originalnu dnevnu arhivu; ostali ZIP prefiksi ne mijenjaju njezinu strogu shemu. Izričita izvanmrežna obnova samo istog vlasnika, u praznu destinaciju, bez prepisivanja. Ako opcionalni paket nije čitljiv, ostali valjani paketi ostaju dostupni; nepotpun paket nema manifest. Svi dokazi su sintetički; stvarna produkcija, stvarna potpunost korisnikove povijesti i odobrenje početnog dohvata zasebni su uvjeti objave.

### Treći MCP paket (razvojni kandidat, još nije aktiviran)

Postojeći zajednički raspored proširen je na 14 poslova; novi posao samo čita aktualne postavke RUNNING zona pulsa jednom svakih šest sati (ili kroz dopušteni zajednički ručni ciklus). Izvorne BPM granice i potvrđena metoda ostaju točni, nedostajuća konfiguracija ne postaje proizvoljna zadana zona. Zapis pripada točnom owneru/bazi i trenutku opažanja, nije povijesna konfiguracija odabranog dana. Sprema se u odvojeni namespace trenutnih postavki i ZIP članku; postojeće četiri dnevne sheme ostaju neizmijenjene.

U postojećem konfiguriranom MCP-u Health Status, temperatura kože, Pulse Ox i Training Readiness imaju pasivni lokalni prikaz već potvrđenih podskupova, bez novog Garminova poziva pri otvaranju ili `force` GET-u. Osobni rasponi, satni/visinski profil, puni readiness faktori i kalibracija nisu nadomješteni izmišljenim podacima. Stariji bogati izvještaj zaseban je, jasno označen legacy prikaz uz potvrđen postojeći lokalni pin; nedostajući ili promijenjeni pin sakriva ga bez brisanja i bez pripisivanja starih bajtova novom vlasniku. Za Running Tolerance izvorni MCP dnevni km zasebna je sekcija od preciznijeg starog native prikaza, bez spajanja. Izvan MCP režima zadržan je stari ugovor.

Postojeći recent_activity posao može dohvatiti još jedan točan korak: originalni FIT (ograničen na kratko potvrđeno trčanje, do 80 minuta, do 5.000 zapisa, bez GPS/koordinata/izvorne datoteke) ili stvarno zabilježene exercise sets za strength_training. Očuvani postojeći sažeci/dionice i ručni podaci; rezultat ne postaje puni Garmin Connect uređeni zapis. Odabrani stvarno izmjereni uzorci udaljenosti, pulsa, brzine, visine i snage mogu se ponovno prikaziti lokalno za kompatibilni graf; ne uvode se izmišljene putanje, cadence/stride/ground-contact ili nedostajuće vrijednosti. I dalje jedan podkorak po paketu, UTC256/337,5 sekundi po aktivnosti, zajednički središnji guard i odgođeni pokušaji. Nije uveden novi worker ni V2. Ne postoje tvrdnje o potpunom backfillu ili bogatom GET ugovoru prije prave provjere izvora.

### Potvrda aktivacije MCP-02

GPS-20261224-mcp-02 aktivan 24.12.2026. u 06:44 CET. Prvi stvarni lokalni MCP ciklus: potvrden isti profil, 12/13 poslova primilo podatke, Hill Score odgoden; zastita clear. Lokalni VO2 i trcanja potvrdeni na stvarnom API-ju. Raniji opis kandidata je povijesni; puna pokrivenost svih izvora jos nije dokazana.

### Potvrda aktivacije MCP-03

GPS-20261224-mcp-03 aktiviran je 24.12.2026. u 07:41:40 CET službenim postupkom, uz provjeru obje adrese, integriteta manifesta, Wikija i udaljenog commita `43fb1af6ffa07845c0b311d6dbfcb806fe717b6a`. Četrnaest poslova je registrirano; odgođeni red sačuvan. Četiri pasivna produkcijska lokalna prikaza potvrđena su bez dodatnih MCP poziva. Potpuna povijesna pokrivenost svih metrika ostaje zasebna provjera.

### MCP-04 – ubrzanje osvježavanja i Running Economy

Aktiviran 24.12.2026. u 08:10:29 CET. Zadržani su svih 14 poslova, desetominutni ritam, ručna obnova, lokalna pohrana i zaštite. Za provjereni jednostavni MCP dohvat razmak iznosi najmanje 10 s nakon dovršetka, složeni/nesigurni ostaju konzervativni. Simulirani ciklus 391 → 182 s uz isti broj poziva; stvarni prvi ciklus još nije potvrđeno izmjeren. Ne preuzima se kompletna povijest pri svakom krugu. Running Economy više ne dodaje lokalno izmišljene točke; graf spaja stvarne izvorne datume. Aktivacija, manifest, dvije adrese, Wiki i master `b16e5047d5086e1affb81b7fd194197ec1bb8e85` potvrđeni.

### Stvarni prvi automatski ciklus MCP-04

24.12.2026. prvi neiznuđeni ciklus: trajna rezervacija početka 08:20:18,307 CET, posljednji zapis 08:23:01,405 CET (163,097 s), lokalni status `completedCycles=1` i `running=false` opažen u 08:23:02,137. Pasivna provjera svake dvije sekunde: zadnje mirovanje 08:20:17,170; prvi running 08:20:19,179; zadnji running 08:23:00,119. Od 14 registriranih poslova 12 je bilo dospjelo: 11 received, 1 empty (prior_summary); dva prethodna statusa nisu se mijenjala (Hill Score još deferred i zone pulsa još unutar 6-satnog intervala). Provider hold null u završnom očitanju. Nema ručnog osvježenja ili novog stvarnog izvornog poziva tijekom mjerenja. Sljedeći nominalni početak 08:30:18. Ovo je stvarno trajanje različitog broja dopuštenih poslova, ne isti test svih 14 iz simulacije. Lokalni datirani VO₂ prikaz nakon ciklusa zadržava stvarnu točku za odabrani današnji datum. Ne tvrditi opaženi redraw već otvorenih grafikona bez vizualnog dokaza; povijesna pokrivenost i svi nepodržani izvori ostaju otvoreni.

### MCP-05 – lokalno osvježavanje, Health Status/Puls Ox i usporedba intervala

Aktiviran 24.12.2026. 09:13:57 CET službenim postupkom; prethodno MCP-04, manifest, obje adrese, Wiki i Git potvrđeni. Pregled automatski čita lokalno spremljeni puls, stres i Body Battery, bez ponavljanja izvornog dohvata. Uklonjene suvišne UI kontrole. Dnevni Pulse Ox prihvaća stvarne, pravilno označene izvore; Health Status uspoređuje potvrđene noćne vrijednosti bez izmišljanja Garmin osobnih granica. Različit broj radnih intervala ne blokira cijelu usporedbu. Uparuju se samo stvarno usporedive dionice. Postojećih 14 poslova i zaštita ostaju; posebna povijesna dopuna je ISKLJUČENA. Nepotpuna bogata povijest nije predstavljena kao potpuna.

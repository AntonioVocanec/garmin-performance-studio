# Prehrana oko treninga

**GPS-20261212-training-fuel-01** · [Manifest](release-manifest.json) · [Rezultati provjera](verification.json) · [Prethodno izdanje](../GPS-20261212-energy-target-01/ACTIVATION.md)

Izvor `2446f7411043b7a765dd42d04d4fccd228ead060` nad prethodnim stanjem `68529fc298ffc7fcec08aa8c2d5e17fa4e2f57f9`.

## Od dnevnika do usporedbe trčanja

U **Prehrana → Trendovi → Prehrana oko treninga** odaberi datum i, kad ih ima više, trčanje. Ako za taj dan nema trčanja, prečac vodi do zadnjeg dostupnog u pretraženom razdoblju. Automatski odabir traži do 84 dana unatrag.

| Pitanje | Što se može pročitati |
| --- | --- |
| Koliko sam upisao dan prije trčanja? | Ugljikohidrati prema dnevniku, energija i najveći pojedinačni evidentirani izvor ugljikohidrata. Planirane i pripremljene porcije bez evidentirane konzumacije ne ulaze u zbroj. |
| Je li to uobičajeno za mene? | Razlika prema osobnom medijanu prethodnih 28 kalendarskih dana. Svaki pokazatelj navodi broj potpunih potvrđenih zbrojeva. Za prikaz medijana trebaju barem tri takva dana. |
| Što sam upisao na dan trčanja? | Zaseban dnevni zbroj ugljikohidrata, energije i proteina te status dnevnika. Vrijeme upisa ne otkriva kad je obrok pojeden. |
| Jesu li treninzi usporedivi? | Odvojene skupine tempa pri sličnom pulsu i pulsa pri sličnom tempu. Za svaku se vidi broj datuma i pokrivenost dnevnicima. Ako nedostaju podaci, poveznica otvara točan datum dnevnika. |
| Ponavlja li se razlika? | Gumb otvara usporedbu parova uz sličan san i prethodno opterećenje. Pregled obuhvaća 28 ili 90 dana. Pravila i pojedini parovi dostupni su na zahtjev. |

## Provjera tumačenja

Za trčanje na datum D prethodni je dnevnik D−1. Osobni medijan obuhvaća D−29 do D−2 uključivo. To je širi kontekst svakodnevnog unosa. Usporedba prije sličnih trčanja koristi samo prethodne dnevnike prihvaćenih aktivnosti, uz izuzimanje zajedničkog dnevnika s istog datuma. U oba slučaja prazan ili nepotvrđen dnevnik izostaje iz usporedbe. Stvarna nula ostaje vrijednost, djelomičan zbroj je označen, a procjene su vidljive. Za uparene povijesne obrasce procjene se isključuju.

Za zajedničko tumačenje bira se skupina s više usporedivih prehrambenih pokazatelja, zatim s više potpunih zbrojeva. Kod izjednačenja prednost ima skupina izdvojena za izvedbu. Smjer ili veličina prehrambene razlike ne određuju izbor. Obje skupine ostaju dostupne u detaljima. Jedan ili dva ranija datuma ne daju dovoljno podataka za izdvajanje razlike u izvedbi. Ni ponavljanje obrasca ne dokazuje uzrok.

### Primjer sa sintetičkim podacima

[Mobitel](primjer-390.png) · [Širina 862 px](primjer-862.png) · [Računalo](primjer-1366.png)

U primjeru je dan prije trčanja zabilježeno 212 g ugljikohidrata. Medijan pet potpunih dnevnika u prethodnih 28 dana je 260 g, pa je razlika 48 g manje. Za tempo je dostupan jedan usporediv datum, za puls dva. Jedini uporabljiv dnevnik prije sličnog trčanja pripada drugoj skupini. Raniji prikaz mogao ga je previdjeti. Prikazane su izmišljene vrijednosti za provjeru rada alata.

## Tehničke provjere

- API v2 proširuje postojeće čitanje dnevnika. Nema dodatnog zahtjeva za osobni medijan ni za dan trčanja. Povijest parova dohvaća se pri otvaranju. API v1 ostaje kompatibilan.
- Aktivnost odabrana iz Trendova ostaje odabrana pri prvom učitavanju prikaza detalja i po povratku. Referentna aktivnost može biti izvan prvih dvanaest redaka.
- Svelte provjera bez grešaka i upozorenja. Vite i dalje prijavljuje veličinu paketa ECharts. Provjere su izvedene na izdvojenim bazama i simuliranim vanjskim odgovorima.
- U dodatnim provjerama WebKita i Firefoxa registracija servisnog radnika isključena je radi pouzdanog presretanja testnih zahtjeva. Cijeli skup za Chromium koristi uobičajenu registraciju.
- Obje adrese provjerene su usporedbom sadržaja svih datoteka s manifestom, provjerom zdravlja servisa i pokretanjem scenarija nad objavljenim sučeljem s izdvojenim testnim odgovorima. Postojeći lokalni dodatak `NutritionRecoveryComparison.svelte` zadržan je uz provjeru sažetka.
- Nema promjene sheme. Prije aktivacije spremljeni su lokalna sigurnosna kopija, prethodni izvori i oba paketa. Stari resursi s jedinstvenim imenima ostaju dostupni već otvorenim stranicama.

## Povrat

Na računalu koje poslužuje Studio lokalni paket u `backups/GPS-20261212-training-fuel-01` sadrži prethodni HTML, izvore i provjerene arhive. Za povrat ovog izdanja, dok su još aktivni njegovi izvori, provjeri da nema kasnijih izmjena i uz odobrenje pokreni `py -3.14 -B backups/GPS-20261212-training-fuel-01/deploy.py rollback`. Postupak vraća prethodni HTML i dva poslužiteljska modula, ponovno pokreće Studio i provjerava prethodne datoteke. Git povijest ostaje sačuvana pa radnu kopiju i udaljenu granu treba zasebno uskladiti odgovarajućim povratnim commitom. Baza se ne vraća tim postupkom.

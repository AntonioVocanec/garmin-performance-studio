# Running Economy u kartici Trening & Load

## Zaštita alata pri redizajnu

**Razvoj je pauziran. Samo izvorni razgovor za Running Economy smije mijenjati kod i ponašanje alata.** To je razgovor u kojem je nastala implementacija `6c6e168`. Ako ne možeš potvrditi da radiš u tom razgovoru, vrijedi samo dopuštenje za premještanje.

- U drugim razgovorima smiješ premjestiti isključivo cijelu sekciju zajedno sa zaštitnom napomenom i pripadajućom stavkom navigacije. Pravilo prati alat i nakon premještanja.
- Sačuvaj `#running-economy`, `#running-economy-panel`, `#running-economy-root`, unutarnji izgled, tekstove, kontrole, odabir datuma, izračune, graf, razrede, sažetak u Trendovima, Garminov dohvat, obradu podataka i offline izvoz. Ne mijenjaj ih ni posredno kroz zajedničke stilove, komponente, API ili testove.
- Nakon premještanja provjeri otvaranje iz navigacije, iz Trendova i putem izravne poveznice. Ako je potreban zahvat u sam alat, ostavi ga nepromijenjenim i prijavi nalaz za izvorni razgovor.

## Izvanmrežna proba

Nakon `pnpm install --frozen-lockfile` pokreni `pnpm preview:economy`. Otvori `tmp/Running-Economy.html` izravno u pregledniku. Svi stilovi, programski kod, ilustracija i primjeri nalaze se u toj datoteci. Otvaranje ne zahtijeva poslužitelj, mrežu ni Garminovu prijavu.

Izbornik Prikaz nudi napredak, veću potrošnju, jedan zapis, praznu povijest i ručni unos. Podaci primjera su izmišljeni. Za ručnu usporedbu prepiši barem dvije procjene s različitim datumima. Ponovni unos za isti dan zamjenjuje zapis. Osvježavanje stranice briše unose.

## Osobna offline kopija

Za izričit dohvat s vlastitog računa pokreni `pnpm preview:economy:personal` uz postojeću lokalnu Garmin Connect sesiju. Naredba dohvaća dnevne procjene za zadnjih 365 dana i izrađuje `tmp/Running-Economy-Osobno.html`. U datoteku ulaze datumi, vrijednosti, razredi i vrijeme dohvata. Sadrži privatne podatke, pa je čuvaj izvan Gita. Otvaranje HTML-a ne pokreće novi dohvat.

Prečaci ispod grafa vode do prvog zapisa i svake promjene vrijednosti u odabranom razdoblju. Prekidi na grafu označavaju dane bez valjane procjene.

## Što predstavlja vrijednost

Garmin procjenjuje koliko je mililitara kisika potrebno po kilogramu tjelesne mase za jedan kilometar trčanja. Manja vrijednost označava bolju ekonomičnost. Za procjenu koristi profil, povijest aktivnosti, puls, brzinu i dinamiku koraka. Posebno je važan gubitak brzine pri kontaktu s tlom. Za prve procjene potrebno je više trčanja na otvorenom ili atletskoj stazi uz kompatibilan uređaj i senzor poput HRM 600. Garmin preporučuje lagana trčanja od najmanje 30 minuta na ravnoj podlozi. Trčanje na traci i trail ne ulaze u izračun. [Garminov opis metrike](https://www8.garmin.com/manuals/webhelp/GUID-025D75CF-3445-49E1-8D81-1AA74AB4E00F/EN-US/GUID-6E986507-83A1-4051-9F28-EB79400940A5.html)

Priručnik ne navodi pondere ni potpunu formulu. Studio prikazuje izvorne procjene iz odgovora `/api/garmin-profile` i računa samo opisne razlike. Puls ili tempo bez Garminova zapisa ne daju zamjensku procjenu. Simulator primjenjuje [Garminove referentne tablice](https://www8.garmin.com/manuals/webhelp/GUID-025D75CF-3445-49E1-8D81-1AA74AB4E00F/EN-GB/GUID-DA21F870-0359-4B85-BB1D-5A282DB6EA7F.html) na cijeli broj. Izbor tablice ne mijenja Garminov profil, izvorni razred ni povijest. Ako u izvoru nedostaje razred, ostaje nepoznat.

## Čitanje grafa

Razdoblje obuhvaća 28, 90 ili 365 kalendarskih dana uključujući odabrani datum aplikacije. U ručnoj probi završava najnovijim unosom. Dani bez zapisa ostaju prazni. Linija povezuje točke prema stvarnom razmaku datuma. Svaki datum ima najviše jedan valjan zapis. Dva dana s jednakom vrijednošću mogu prikazivati istu Garminovu procjenu.

Početni odabir je zadnji dostupan zapis u razdoblju. Dodirom točke ili strelicama odaberi drugi zapis. Home i End skaču na prvi i zadnji. Promjena se računa od prvog zapisa do odabranog. Primjerice, pad s 211 na 199 iznosi 12 ml O₂/kg/km, odnosno 5,69 % početne vrijednosti. To ne utvrđuje uzrok ili promjenu vremena utrke. Minimum i broj dana odnose se na cijelo razdoblje. Jedan zapis nije dovoljan za razliku.

## Provjera

- `node --experimental-strip-types --test tests/economy-*.test.mjs` provjerava model i samostalni HTML u Chromiumu.
- `py -3.14 -m unittest discover -s tests -p test_running_economy.py` provjerava normalizaciju zapisa.
- Nakon `pnpm check` i `pnpm build`, pokreni `pnpm exec playwright test tests/e2e/running-economy.spec.ts` u izdvojenoj radnoj kopiji.

Prije aktivacije na istom datumu usporedi izvornu vrijednost i razred s Garmin Connectom te potvrdi dodir i pomicanje stranice na fizičkom mobitelu.

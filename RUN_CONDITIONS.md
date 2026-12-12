# Vrijeme i vjetar na ruti

Za završeno trčanje otvori **Trening & Load → Analiza trčanja**. Možeš odabrati datum i jedno od trčanja tog dana ili otvoriti analizu iz detalja aktivnosti. Stara poveznica `#nutrition-training-context` vodi na `#run-analysis`. U Trendovima prehrane više se ne učitava analiza trčanja.

Na otvorenom se vrijeme i vjetar na ruti ocjenjuju zasebno. Otvori sažetak pa odaberi kilometar ili **Usporedi dionice**. Odaberi dvije različite dionice za usporedbu vjetra, tempa, pulsa i uspona. Zadnja dionica može biti kraća od kilometra. Ispod sažetka ostaju dnevnik, prethodno opterećenje, oporavak i usporedba s drugim trčanjima.

## Kako čitati oznake

| Oznaka | Vrijeme | Vjetar na ruti |
|---|---|---|
| Dostupno | Za vrijeme trčanja postoje temperatura, vlaga, kiša, brzina vjetra i udari te smjer kada vjetar puše. | Vremenski usklađen GPS trag i podaci o vjetru pokrivaju najmanje 95 % cijele udaljenosti i najmanje 95 % svake dionice. |
| Djelomično | Postoji samo dio vremenskih podataka. | Procjena postoji za dio rute. Uz dionice s prazninama prikazan je postotak pokrivenosti ili obavijest o nepoznatom vjetru. |
| Nedostupno | Nedostaje potvrđeno područje, vrijeme trčanja ili satni vremenski zapis. | Nema pouzdanih parova smjera kretanja i vjetra. |

Prag od 95 % pravilo je prikaza. Pokrivenost opisuje koliko je rute bilo moguće obraditi. Točnost lokalnog vjetra ovisi i o reljefu, zgradama i zaklonu. Usporedba s pulsom i tempom sama po sebi ne utvrđuje uzrok promjene rezultata.

## Izračun i ograničenja

- Poslužitelj provjerava identitet aktivnosti, početak u UTC-u, trajanje, udaljenost i redoslijed točaka. Preskače pauze, dugačke prekide i nepouzdane pomake. Početna lokacija bez traga može biti dovoljna samo za vrijeme.
- [Open-Meteo Forecast](https://open-meteo.com/en/docs) pokriva posljednjih sedam UTC dana. Za starija trčanja koristi se [Open-Meteo Archive](https://open-meteo.com/en/docs/historical-weather-api). Dohvat podržava završene aktivnosti do 48 sati. Temperatura i vlaga predstavljaju vremenski prosjek. Kiša i najjači udar odnose se na cijele sate koje je trčanje zahvatilo.
- Za svaku valjanu dionicu između GPS točaka procjenjuje se smjer vjetra na visini od 10 m interpolacijom satnih vektora. Smjer izvora vjetra projicira se na smjer trčanja i okomicu. U kilometarskom prosjeku vjetar u prsa i u leđa može se poništiti. Za bočni vjetar prosjek se računa iz apsolutnih iznosa. Težina svakog doprinosa je prijeđena udaljenost.
- Za zbroj metara svaka dionica pripada jednoj kategoriji. Ako je uzdužna komponenta manja od polovice brzine po apsolutnoj vrijednosti, vjetar je bočni. Preostale dionice označene su prema predznaku ili kao zatišje ispod 0,05 km/h. Ako se jaki suprotni satni vektori pri interpolaciji gotovo ponište, smjer ostaje nepoznat.
- Podatak o najjačem vjetru u prsa prikazuje se samo uz potpun status vjetra i barem dvije dionice. Temelji se na najvećoj pozitivnoj prosječnoj uzdužnoj komponenti po kilometru.

## Privatnost i rad bez mreže

`GET /api/activities/{activity_id}/conditions` vraća sažetak i dionice uz `Cache-Control: private, no-store`. Vremenski servis prima jedno područje zaokruženo na 0,1° za cijelo trčanje i potrebne UTC datume. GPS trag, identifikator aktivnosti, puls i točno vrijeme ostaju izvan tog zahtjeva.

Satni podaci ostaju u memoriji do deset minuta za novije dane ili do 24 sata za arhivske dane. Istodobni upiti za isto područje i dan dijele dohvat. Nakon nedostupnog odgovora sljedeći mrežni pokušaj moguć je za 30 sekundi. Uvjeti se učitavaju zasebno od glavnog pregleda treninga. Promjena sheme baze nije potrebna.

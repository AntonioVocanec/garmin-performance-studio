# Analiza trčanja V2

Alat se otvara iz Trening & Load, iz detalja aktivnosti ili preko `#run-analysis`. Promjena datuma u Analizi vrijedi samo za alat. Kod više trčanja istog dana odabir je vezan uz ID i lokalni datum. Prečac za zadnju četvrtinu i povratak na početak dijele istu tipku kako bi se očuvao fokus. Sidra `#run-analysis-panel` i `#run-analysis-root` ostaju ista.

## Kako čitati rezultate

- Zaglavlje pokazuje odabrano trčanje i dostupnost izvora. Zaključak razdvaja izmjereni rezultat od usporedbe s osobnim referencama. Sličan tempo i sličan puls odgovaraju na različita pitanja.
- Tijek ovog trčanja po kilometrima daje redoslijed unutar jedne aktivnosti. Dionice u odnosu na ranija trčanja prikazuju i podatke odabrane aktivnosti kad nema dovoljne povijesti za usporedbu. U intervalima se odvojeno prikazuju izvedba prema planu i mogući porast umora.
- Regionalni vjetar i projekcija vjetra duž rute imaju različito značenje. Pokrivenost rute ostaje uz procjenu. San i opterećenje imaju datum i osobnu referencu gdje postoji dovoljno podataka.
- U osobnoj usporedbi UH razlika se računa kao rezultat uz manji unos umanjen za rezultat uz veći unos. Retrospektiva prikazuje obratni smjer. Čitaj redoslijed ispisan uz pokazatelj. Bilanca je unos umanjen za potrošnju, a deficit potrošnja umanjena za unos. Povezanost ne dokazuje uzrok.

## Izvori dionica i granice mjerenja

`SectionReader` koristi putanje sažetka i detalja odabrane aktivnosti. Ako postoji valjan sažetak i servis za graf vrati HTTP 404, samo Analiza preko već prijavljene Garmin Connect sesije čita detalje iste aktivnosti, uz iste veličine zahtjeva. Primjenjuju se postojeća predmemorija, ograničenja dohvata i provjera identiteta. Zabrana pristupa i ograničenje poziva ne pokreću zamjenski dohvat. Nema novog API-ja, pohrane traga ili sheme.

`run_track` provjerava datum, UTC vrijeme, udaljenosti, aktivno vrijeme sata i valjanost susjednih uzoraka. `run_sections` reže samo valjane intervale na granicama dionice. Kad granica odgovara stvarnom uzorku, koristi se prvo vrijeme dosezanja te udaljenosti. Time rupa izvan dionice ne umanjuje njezinu vremensku pokrivenost. Stajanje na rezu pripada sljedećoj dionici, na stvarnom cilju završnoj. Pauza sata je isključena. Početak i kraj cijele aktivnosti zadržavaju stvarne vremenske granice.

Puls je ponderiran aktivnim sekundama s valjanim pulsom. Tempo se računa iz aktivnih sekundi i stvarno pokrivenih metara. Tempo u kretanju izostavlja stajanje. Pragovi pokrivenosti ostaju 95 %. Ispod 200 m završnica na grafikonu ostaje bez izračuna. Birač proizvoljne dionice prihvaća cijele metre od najmanje 1.000 m i dopušta završetak na cilju. Cijeli kilometri prikazani su u min/km. Nedostupne vrijednosti ostaju prazne.

## Provjera i zaštita

Sintetički podaci u `preview/run-analysis/seed.py` služe testu predznaka u `tests/test_run_interpretation.py`. Rubovi rupa, stajanje, nejednaki razmaci, pragovi te dohvat provjeravaju se u `tests/test_run_sections.py`. Dvostruki Enter pokriva `tests/e2e/run-purpose.spec.ts`. Za provjeru rada s osobnim podacima koristi samo ovlaštenu sesiju i objavi isključivo agregirane rezultate.

Po završetku individualne aktivacije razvoj je ponovno pauziran. Izmjene ponašanja dopuštene su samo u izvornom razgovoru `01a2694c-51c5-76c3-a459-289261351366`. Drugi razgovori mogu premjestiti cjelinu s napomenom i navigacijskom stavkom uz očuvanje identiteta, poveznica i povrataka.

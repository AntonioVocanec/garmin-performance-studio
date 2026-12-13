# Osobne reference i jedinice

**Pregled V1.1** koristi ovu bazu za san, HRV i puls u mirovanju. Za Body Battery prikazuje stvarne uzorke. Procjena gubitka znojem zaseban je zbroj aktivnosti. [Testovi granica kvartila i obuhvata](tests/test_overview_v11.py).

Prije objedinjavanja Pregled je mogao računati delta HRV-a od jedne noći, Laboratorij je na grafu tražio sedam dana, kartica oporavka iznova je računala razliku, a analitika prehrane imala je vlastiti medijan i kvartile. Svi sada koriste studio_analytics.baseline.reference. Sažetak odabranog dana koristi već dohvaćene i datumski usklađene vrijednosti. Oporavak preuzima isti objekt. Analitika prehrane primjenjuje istu funkciju na postojeće arhivske retke. Različita pokrivenost tih izvora može dati drukčiji rezultat.

Metoda prior28-median-q7-v1 uzima 28 prethodnih lokalnih kalendarskih dana. Za HRV i RHR vrijede konačne pozitivne vrijednosti, za sekunde sna i izričita nula. Ponavljanje iste vrijednosti na isti datum broji se jednom, a konflikt bez vremena revizije isključuje dan. Zadržavaju se valjani ekstremi. Za opisni medijan i srednjih 50% opažanja traži se sedam različitih valjanih dana za sve tri metrike. Prag je postojeći minimum oporavka; nema potvrđene zasebne granice za medicinsko tumačenje ili visoku pouzdanost. Kvartili se linearno interpoliraju na indeksu (n−1)p. Za konstantan uzorak granice se podudaraju. Položaj na samoj granici pripada rasponu. Apsolutna razlika ima izvornu jedinicu, predznačena delta govori o smjeru, postotak koristi medijan kao nazivnik samo kada je različit od nule. Izostanak trenutačnog mjerenja čuva raspoloživu referencu i uklanja odstupanje. Metoda ne proizvodi ocjenu spremnosti.

Ugovori PersonalReference u Pythonu i TypeScriptu sadrže metriku, datum, trenutnu vrijednost, jedinicu, datume prozora, očekivane, valjane, nedostajuće i minimalne dane, status uzorka i mjerenja, medijan, kvartile, predznačenu i apsolutnu razliku, relativni postotak, položaj, svježinu trenutnog izvora i verziju. Svježina nepoznata u arhivskom putu ostaje unknown. Pokrivenost prozora i svježina trenutne vrijednosti odvojene su karakteristike. Garminov izvorni tjedni HRV, RHR i trendovi drugih trajanja zadržavaju vlastito značenje.

| Metrika | Ulaz koji adapter koristi | Normalizacija i prikaz |
|---|---|---|
| Duljina koraka | avgStrideLength, cm | Jednom podijeliti sa 100; postojeća provjera 0,2–4 m. Hrvatski prikaz s dvije decimale u detalju, povijesnoj usporedbi i ručnoj tablici. |
| Kadenca | averageRunCadence / averageCadence | Prenijeti izvornu brojku kao spm. Postojeći izvori ne daju dokaz da vrijednost treba množiti s dva. Pojedinačni izvori koji šalju cikluse trebali bi zaseban potvrđen ugovor. |
| Kontakt s tlom | Garmin trajanje kontakta, ms | Bez skaliranja; detalj i sažetak cijeli ms. |
| Vertikalna oscilacija | Garmin oscilacija prema postojećem adapteru, cm | Bez skaliranja; do jedne decimale. |
| Vertikalni omjer | Garmin omjer izražen u % | Bez skaliranja; do jedne decimale. |
| Snaga | Prosječna snaga aktivnosti ili directPower niza, W | Bez skaliranja; detalj i sažetak cijeli W. |

Za metrike osim koraka ručna tablica zadržava postojeći formatter s najviše jednom decimalom. Usporedni overlay prikazuje puls i tempo. Jedinice su provjerene prema poljima i potrošačima ove aplikacije; dostupnost pojedinog senzora nije zajamčena. Nema izmjena u arhivi, dohvatima, cacheu, Garminovim klasifikacijama, dugu sna ili prehrambenim ciljevima.

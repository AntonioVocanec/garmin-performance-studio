# Planer obroka V5

Izdanje `GPS-20261216-nutrition-planner-v5-01` aktivirano je iz `ee10994827be893b107cad855cd1f68203d827f4` na osnovi `f5fa02f69e66d905c4c4f7ff8345124879b364a6`.
Prethodno aktivno izdanje bilo je `GPS-20261216-run-recovery-01`.

U Prehrani otvori Trendovi → Energija i sastav prehrane → Planer obroka.
Izravna poveznica je `#nutrition-intelligence`. Zadržano je i sidro `#zamjena`.
Planer spaja prijedloge porcija s usporedbom obroka, pojedinačnih stavki i sastojaka.
Simulacija koristi postojeće recepte, deklaracije i dnevnik. Spremanje varijante
stvara novi recept s poveznicom na izvornu verziju. Za unos u dnevnik postoji zasebna potvrda.
Arhiviranje provjerava verziju i aktivne veze. Nema migracije baze.

Kulinarska pravila prepoznaju ulogu sastojaka, teksturu, toplinsku obradu, moguće alergene
i raspodjelu količina po koracima. Za nejasne zamjene traži se pregled uputa prije spremanja.
Provjera ne jamči sigurnost, odsutnost alergena ili uspjeh pripreme.

## Provjere

- Python 899/899. Typecheck bez grešaka i upozorenja. Produkcijski build prošao.
- Chromium, širi paket Prehrane i planera, 220/222 u prvom prolazu. U zajedničkoj QA bazi
  promijenjene su postavke obroka tijekom testa, a AI scenarij našao je već spremljenu
  deklaraciju umjesto očekivanog USDA izbora. Serijska provjera obaju zahvaćenih specova
  i nutrition.spec.ts na čistoj QA bazi prošla je 19/19 na istom buildu.
- Firefox 9/9 i WebKit 9/9 ciljanih scenarija. Pregledničke širine od 320 do 1920 px.
  Fizički Android i iPhone ostaju OPEN.
- Osam QA agenata isprobalo je stvarnu integraciju u izoliranoj bazi. Ocjene su subjektivne.

| QA | Scenarij | Ocjena / 10 |
|---|---|---|
| 1 | Dvije zamjene i naziv varijante | 9,8 |
| 2 | Tri zamjene, uklanjanje srednje i cijeli recept | 10 |
| 3 | Izvedena varijanta nakon arhiviranja prethodne | 9,5 |
| 4 | Neuobičajena zamjena i upozorenje nakon ponovnog otvaranja | 9,7 |
| 5 | Sedam datuma, fiksne količine i nedovoljna povijest | 9 |
| 6 | Tipkovnica, nacrt, duplikat i drugi preglednik | 9,5 |
| 7 | Vaga, duge upute, 320 px i povećani tekst | 9 |
| 8 | Prijenos 1,5 porcija do potvrde unosa | 9,8 |

Nakon prvog QA4 prolaza dodano je ponovno upozorenje za meso i ribu i provjereno nakon učitavanja.
QA5 nije imao potvrđene dane. Zaseban automatizirani test provjerio je izostavljanje i vraćanje dana s ciljevima.

## Produkcija i povrat

Aktivacija je uključila SQLite online backup, provjeru integriteta i stranih ključeva, restart službenog
zadatka i zamjenu ulaznog HTML-a uz zadržavanje prethodnih resursa. Provjereni su health,
161 ruta, 189 datoteka po adresi te 50 datoteka specifičnih za prethodni build.
Lokalno i preko Tailscalea otvoren je postojeći recept i pregled dviju zamjena bez upisa.
Usporedba svih 31 nutritivnih tablica s kopijom nakon provjere nije pronašla razlike.

Privatna kopija je u `backups/GPS-20261216-nutrition-planner-v5-01/database.sqlite3`. Za regresiju ovog izdanja prije
daljnjih isporuka pokreni `py -3.14 -B backups/GPS-20261216-nutrition-planner-v5-01/deliver.py rollback` iz produkcijskog
korijena. Skripta provjerava pripadnost izdanju, vraća prethodni HTML i tri Python modula
iz kopije izvora, ponovno pokreće poslužitelj i provjerava prethodne resurse na obje adrese.
Provjeri zdravlje i rute, zatim uskladi Git zasebnim povratnim commitom. Bazu ne vraćati
zbog regresije aplikacije. Arhiva izvora i oba frontenda ostaju u istoj mapi.

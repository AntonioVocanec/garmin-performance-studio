# Metode razvoja – mrežni odgovori i godišnja arhiva
2026-12-23

## Odluke

Zadržati razlikovanje prekida i isteka zahtjeva te obradu velikog odgovora u radnoj dretvi uz provjeru sadržaja.

## Izmjene

### 2026-12-23 | I01 | Mrežni prekid nakon HTTP zaglavlja

- Problem: zahtjev je primio zaglavlja HTTP 200, ali je čitanje otvorenog tijela otkazano. Klijent je prijavljivao da je sadržaj neispravan; čak se i istek ograničenja predstavljao kao nevaljan JSON.
- Uzrok i metoda: `frontend/src/lib/api.ts` sada pri obradi tijela razlikuje vlastito otkazivanje (`AbortError`), istek vremena (`TimeoutError`) i stvarno neispravan sadržaj. Metoda, ograničenja, pravo vlasnika na otkazivanje i broj slanja ostaju isti; nema ponavljanja nesigurnih upisa.
- Prije: tri od tri ciljane regresije pale su iz očekivanog razloga. U Chromium testu stvarnog HTTP toka oba su otkazivanja (GET, POST) bila pogrešno prijavljena kao neispravan odgovor HTTP 200. Poslije: oba vraćaju `AbortError` u sva tri preglednika, uz po jedan zahtjev. Kontrole neispravnog JSON-a i HTTP 429 ostale su ispravne.
- Dokaz: `tests/e2e/api-response-cancellation.spec.ts`, `tests/e2e/api-stream-abort.spec.ts` i postojeći testovi navigacije / dijeljenih zahtjeva; 42/42, Chromium/Firefox/WebKit. Vite build prošao; provjera tipova 0 grešaka i 0 upozorenja. Sintetički loopback, bez stvarnog Garmina, AI-a, korisničkih podataka ili upisa. To je poboljšanje ispravnosti, ne izmjereno ubrzanje.
- Izdanje: GPS-20261223-perf-i01-01. Integracijska provjera prosla. Aktivno od 08:31:41 CET, bez restarta. Obje produkcijske adrese potvrdile 188/188 datoteka i nepromijenjen OpenAPI. Sluzbeni Wiki zapis potvrden; GitHub master 3766a8a4f16b6f93a4200b92114d0e840e500e8e potvrden ponovnim citanjem.

### 2026-12-23 | G03 / G04 | Godišnja arhiva treninga: manje rada na glavnoj petlji

- Problem: velik već JSON-kompatibilan odgovor prolazio je kroz FastAPI-jev ponovni rekurzivni obilazak nakon završetka sinkronog radnika, na glavnoj petlji ASGI-ja.
- Metoda: `app.py:get_training_log` kodira isti objekt pomoću postojećeg `JSONResponse` u sinkronom radniku. Nema dodatnih procesa/dretvi. Čuvaju se sva polja, redoslijed, S/Š slova, nula i nepoznate vrijednosti, stara povijest, trenutačna kompresija i zaglavlje `private, no-store`. Baza i politika Garmina nisu promijenjene.
- Na sintetičkom arhivu s 1.000 aktivnosti/500 dana, prije → poslije: bez kompresije medijan 44,069 → 22,871 ms (P95 46,842 → 23,394); uz gzip 45,647 → 24,124 ms (P95 46,858 → 24,932). Po 100 kontroliranih naizmjeničnih parova za svaki način. Svih 200 parova zadržalo je ista dekodirana tijela (272.167 B; gzip 11.225 B). To su vremena pojedinačne rute na lokalnom ASGI prijevozu, nisu ubrzanje otvaranja cijele aplikacije. U 100 odvojenih serija s četiri istodobna zahtjeva najveći zastoj mjerne petlje u medijanu 34,952 → 13,595 ms.
- Izolirana zajednička provjera na roditelju prvog izdanja ciklusa: `tests/test_training_log_wire.py` i povezani testovi 61/61, bez preskakanja; isti cijeli generirani OpenAPI ugovor (176 putanja). Prethodni kod pada na novoj provjeri nepotrebnog obilaska. Probni kompozitni indeks nije prihvaćen: dobit oko 0,408 ms, rast baze za 28.672 B i sporiji upis.
- Izdanje GPS-20261223-perf-g04-01 potvrđeno na obje adrese nakon restarta. Udaljeni master a9e957f2. Ponovljeno 61/61 testova backenda i 20/20 objave.

## Provjere

Rezultati uz pojedinu promjenu iznad.

## Otvoreno

Sintetički rezultati ne opisuju stvarni telefon.

## Izvori

Izvorne oznake izdanja i testovi iz odjeljka Izmjene. Sažetak u METODE_RAZVOJA.md.

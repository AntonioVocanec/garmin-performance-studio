# AI recepti u Prehrani

Otvori Prehrana → Recepti → AI recepti ili `#nutrition-ai-recipes`. Napiši jelo ili sastojke. Tipka Enter otvara pregled slanja, a Shift + Enter umeće novi red. Gumb ispod poruke služi za odabir obroka, broja porcija, mase i ostalih uvjeta.

## Što Studio pamti

- **Povijest** otvara i pretražuje razgovore s uspješno dobivenim receptima na istom lokalnom Studiju. Razgovor ima naziv zadnjeg recepta, datum, vrijeme i broj odgovora. Povijest se učitava pri ulasku i pri ponovnom otvaranju popisa. Novi razgovor ostavlja prethodne u Povijesti.
- **Moje preferencije** čuvaju izričito spremljene želje. Primjer je „Preferiram češnjak u prahu.” Kad Studio u poruci prepozna takvu želju, nudi spremanje. Možeš je urediti ili ukloniti. Poništi odabir uz pojedinu želju da je izostaviš samo iz iduće poruke.
- **Uključi prethodni recept** odnosi se na izvorni prijedlog iz zadnjeg odgovora. Naknadne promjene iz uređivača recepta ne prenose se u sljedeći upit. Povijest ne uključuje neposlane skice.

## Pregled i slanje

Prije svakog slanja Studio prikazuje sadržaj upita, odabrane preferencije i, po izboru, prethodni recept. Tek nakon potvrde zahtjev ide OpenAI-ju. Poslužitelj iz lokalnih podataka sastavlja samo odabrani kontekst. Drugi razgovori, cijela povijest i interni ključevi ostaju lokalno. Promjena sadržaja traži novi pregled. Prekid veze ili neuspjeh ne šalje automatski novu poruku.

Odgovor ostaje prijedlog. Provjeri sastojke i količine, prema potrebi zatraži zamjene i otvori recept u uređivaču. Za trajni upis recepta koristi redovno spremanje. Spremanje preferencije ne mijenja zalihe.

## Lokalni ugovor

- `GET /api/nutrition/ai/conversations` vraća popis razgovora i trenutačnu reviziju preferencija. `GET /api/nutrition/ai/conversations/{thread_id}` vraća redom potvrđene upite i primljene prijedloge. Odgovori se ne spremaju u HTTP predmemoriju.
- `POST /api/nutrition/ai/tastes` provjerava reviziju i ključ za ponovljeni zahtjev. U slučaju sukoba otvori aktualnu verziju prije spremanja.
- Za `POST /api/nutrition/ai/preview` nova grupa `chat` prenosi odabrane želje te pri nastavku identifikator razgovora, identifikator zadnjeg odgovora i izbor prethodnog recepta. Poslužitelj pri pregledu i generiranju provjerava pripadnost podataka i redoslijed. `POST /api/nutrition/ai/generate` traži važeći pregled i izričitu potvrdu.
- `nutrition/migrations.py` dodaje veze `nutrition_ai_chat_v1` i preferencije `nutrition_ai_tastes_v1` uz postojeću arhivu. Stari se prijedlog povezuje samo s jednoznačno pripadajućim iskorištenim pregledom. Povezivanje po sličnom vremenu ili naslovu bilo bi nepouzdano. Dodatak je kompatibilan s ranijim čitačem baze. Prije proširenja Studio izrađuje sigurnosnu kopiju.

Provjere se nalaze u `tests/test_nutrition.py` i `tests/e2e/nutrition-ai-recipe.spec.ts`. Za njih se koriste lokalna probna baza i simulirani odgovori davatelja usluge.

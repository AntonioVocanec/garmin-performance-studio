# Garmin Performance Studio – osobni rekordi, Overview i sinkronizacija
2026-12-31

## Izmjene i provjere od 28. prosinca

### 2026-12-28 | Osobni rekordi | Virtualna vožnja i ciljevi bez vezane aktivnosti

- `studio_analytics/mcp_profile_companion_contract.py` provjerava i čuva `virtual_ride` za tip 10. Kod tipova 12–16 bez discipline samo cjelobrojna nula u identifikatoru aktivnosti znači da veza ne postoji. Identifikator rekorda i dalje mora biti pozitivan. Za tjedni niz bez vezane aktivnosti (tip 16) prihvaća se izričita brojčana nula. Nedostajuće vrijednosti, negativne vrijednosti i nevaljani datumi ostaju odbijeni.
- Odvojena provjera preko instaliranog MCP-a nakon ciklusa vraćala je samo vrste polja i razloge odbacivanja. Nije spremala vrijednosti u arhivu. Isti provjereni ugovor primijenjen je u Studiju i MCP-u uz obnovu povezanih kontrolnih sažetaka. Raspored, broj registriranih alata i pravila pristupa ostali su isti.
- Aktivno GPS-20261228-record-coverage-01. Prošla su 182 testa aplikacije i 20 testova objave. Sintetička provjera svih 15 tipova iz primjera pokriva ponovljeno čitanje, odvajanje šest trkačkih disciplina, provjere identiteta i razlikovanje nule od nedostajuće vrijednosti. Izdanje je potvrđeno na obje adrese, uz zadržane prethodne datoteke za sigurnosni povrat.

### 2026-12-28 | Overview aktivnosti

- Prototip Overview i Spojeno/ pred ugradnjom. Model 4.3.x usporediti u jednakim razdobljima, odvojiti precizne i prikazane ulaze, izvore pulsa, vrijeme mjerača i potvrđenu kadencu. studio/izvoz.py i RunAnalysis vežu ID, datum i podtip, najmanje 95 % pokrića km ne potvrđuje trasu. Provjereni parovi izvora, dvostruki izračun, 14 izvornih i 60 spojenih scenarija.
- 29.–30.12. gps_view.py koristi gps_private.read za potvrđeni profil i bazu. U popisu status, detalj ima relativnu geometriju, odvojeno GPS vrijeme i lokalni hrvatski OSM u Basemap.svelte. intensity.ts bira izvor pulsa, tempa i snage zasebno, čuva praznine i označava GPS procjenu. Provjerene rute, izračuni i rad bez vanjskih zahtjeva u tri preglednika, Svelte i Vite. Vidi gps-activity-overview-20261228.

### 2026-12-28 | Sinkronizacija osobnih rekorda i ekonomije trčanja

- `studio_analytics/mcp_profile_extra.py` sada razlikuje vrijeme uspješnog dohvata od promjene rezultata. Prihvaćeni djelomični odgovor zadržava oznaku nepotpune pokrivenosti i kad se sadržaj ne promijeni. Prazan djelomični odgovor, nestanak ranije zastupljene discipline ili manji broj zapisa za neki tip ne mogu isprazniti kartice. Potpuna snimka ostaje zaštićena. Potvrđena praznina i povijest ostaju zasebne.
- `studio_analytics/mcp_running_economy.py` bilježi provjeru trodnevnog razdoblja bez upotrebljivih mjerenja odvojeno od neuspjelog dohvata. Zadržava razmak od 30 minuta za prazno razdoblje. Datum mjerenja dolazi samo iz provjerenog retka, a vrijeme dohvata iz MCP odgovora. Čuvaju se dosadašnje vrijednosti, provjere vlasnika i ograničenja poziva.
- Aktivno GPS-20261228-records-economy-01. Prošlo je 160 testova, uključujući 1.008 simuliranih ciklusa s najviše jednim aktivnim zahtjevom, te 20 testova objave. Službeni postupak na obje adrese potvrdio je istih 221 datoteku i jednake zapise profila prije i nakon restarta. Nema promjene sučelja, ugovora instaliranog MCP-a ni sheme pohrane.

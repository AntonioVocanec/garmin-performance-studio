# Nutrition Data Quality V3

**GPS-20261214-nutrition-quality-v3-01** · 14. prosinca 2026. · [Manifest](release-manifest.json) · [Provjera](verification.json)

Izvor aplikacije `47ac3737da39a67b218992f10b281fd005447dd3` uključuje prethodno aktivno izdanje GPS-20261214-run-patterns-01 na polazištu `b1eefa13d2c147610e1f0992aedf5e082b844b8e`. Lokalna komponenta NutritionRecoveryComparison.svelte ostaje izvan Gita. Njezin kontrolni zbroj u QA i produkciji odgovara prethodnom manifestu.

## Prehrana → Zalihe → Katalog

- Pregled kvalitete razlikuje nesklad iznosa od mogućeg zaokruživanja prema zapisanoj preciznosti. Označava podudaranje nesklada sa spremljenim uvozom i nudi provjeru mogućih duplikata.
- Pregled fotografirane deklaracije označava novosti, promjene jedinice i definicije ugljikohidrata. Nema automatskog spajanja proizvoda.
- U uređivanju odgovarajuće generičke namirnice provjera istog USDA zapisa na 100 g nudi samo usporedive dopune praznih polja. Nula je podatak. Primjena u obrascu i spremanje nove verzije zasebne su radnje. Povijesni obroci ostaju sačuvani.

## Provjera isporuke

- Prošli su pnpm check, pnpm build i 631 Python test. Ostaju upozorenja Vitea o veličini paketa i Starlettea o testnoj ovisnosti.
- Na istom buildu prošlo je 65 ciljanih Chromium provjera kataloga, deklaracija, zaliha i analize trčanja, još četiri provjere unosa obroka u zasebnoj QA bazi te 29 ciljanih Firefox provjera. Vanjski odgovori u QA bili su simulirani. Puni preglednički paket i fizički telefon nisu provjereni.
- Nakon ponovnog pokretanja poslužitelja i atomarne zamjene ulazne stranice, lokalno i preko Tailscalea prošla je provjera zdravlja, 164 aktivne datoteke, 40 dodatnih resursa prethodne verzije i skupa od 139 API putanja. Obje adrese izlažu novi opcionalni parametar quality. Provjereni su filtri, upozorenje o izvoru, uređivanje, izbor fotografije, otvaranje dnevnika, AI obrazac i trendovi bez slanja obrazaca ili pogrešaka konzole. Prethodna kartica zadržala je upit i učitala odgođeni modul.
- U produkciji je provjeren stvarni USDA dohvat bez spremanja. Podaci kataloga i privatni rezultati ostaju izvan Gita.
- Konzistentna kopija i aktivna baza prošle su provjeru integriteta i stranih ključeva. U 52 tablice nema izgubljenih ključeva. U sedam tablica osvježeni su podaci plana, zdravlja i analitičke predmemorije. Prehrambeni zapisi ostali su nepromijenjeni.

## Povrat

Nakon provjere da je izdanje još aktivno i da nema novih lokalnih izmjena pokrenuti `py -3.14 -B backups/GPS-20261214-nutrition-quality-v3-01/deliver.py rollback` iz produkcijskog korijena. Postupak vraća prethodnu ulaznu stranicu i prethodne verzije dvaju Python modula te ponovno pokreće postojeći zadatak. Provjeriti obje adrese i uskladiti Git pregledanim povratnim commitom. Bazu ne vraćati zbog regresije aplikacije. Provjerena kopija za zaseban oporavak podataka je `backups/GPS-20261214-nutrition-quality-v3-01/before.sqlite3`.

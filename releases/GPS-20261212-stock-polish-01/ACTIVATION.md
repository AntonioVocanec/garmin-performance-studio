# Prehrana · Stanje zaliha

Izdanje **GPS-20261212-stock-polish-01** temelji se na izvoru `5c8c543`. Provjera objave završila je 12. prosinca 2026. u 13:51:14 po zagrebačkom vremenu. Prethodno aktivno izdanje bilo je [GPS-20261212-food-stock-ui-01](../GPS-20261212-food-stock-ui-01/ACTIVATION.md).

[Mobitel, 390 px](mobile.png) · [Prikaz na 862 px](tablet.png) · [Računalo, 1366 px](desktop.png) · [Provjere](verification.json) · [Manifest](release-manifest.json)

## Dizajn

Dodaci prehrani i Namirnice dijele izgled naslova, broj stavki, okvire slika, oznake količina i razmake na karticama. Tipke za ručni unos i primitak namirnice koriste isti znak plus i stil kao Novi recept. Fotografiranje deklaracije ostaje jedna zasebna radnja. Na užem zaslonu, kada je uz naslov mjesta samo za ikonu fotoaparata, čitač zaslona i dalje najavljuje punu radnju.

U oba odjeljka ostaju dvije kartice u retku. Na širokom ekranu odjeljci stanu jedan pokraj drugoga. Dulji popisi imaju vlastito pomicanje. Na popisu s više od pet dodataka peti i dalje zauzima cijeli red. Strelica dolje otvara detalje dodatka na kartici, a strelica udesno otvara dijalog namirnice. Broj uz naslov namirnica predstavlja broj prikazanih stavki zalihe, uključujući odvojene primitke iste namirnice.

## Provjera

- Svelte provjera prošla je bez pogrešaka i upozorenja. Vite je izradio paket uz postojeće upozorenje o veličini EChartsa.
- U prvoj cjelovitoj provjeri prošla su 364 scenarija u Chromiumu u pet odvojenih baza. Nakon završne prilagodbe razmaka tipke na mobitelu i opisa datuma prošla su 32 ciljana scenarija u Chromiumu, šest u Firefoxu i pet u WebKitu. Python testovi nisu ponavljani za ovu izmjenu sučelja.
- Na 11 širina između 320 i 1920 px provjereno je prelijevanje sadržaja, a na 390 px i prazni te dugi popisi. Snimke prikazuju sintetičke podatke i ilustrirane bočice. Mobilni je prikaz provjeren u preglednicima.
- Lokalno i preko Tailscalea provjereni su status poslužitelja, SHA-256 svih 159 isporučenih datoteka i po dva interaktivna scenarija s presretnutim API pozivima. Na 390, 862 i 1366 px dimenzije kartica podudarale su se s testnim prikazom. Usporedba bajtova PNG datoteka pokazala je razliku na dijelu snimaka. Najveća izmjerena razlika po kanalu boje iznosila je 1 od 255.
- Za aktivaciju je korišten izravno testirani paket. Za povratak je provjeren izvorni arhiv prethodne isporuke jer ponovna izrada može dati različita imena minificiranih modula. Poslužitelj nije ponovno pokretan. Baza, shema i mrežne postavke ostale su nepromijenjene.

## Povratak

Lokalno su sačuvani prethodni HTML, izvorne datoteke, razlika izvora i oba provjerena paketa. Ako je ovo izdanje i dalje aktivno, u mapi `backups/GPS-20261212-stock-polish-01` naredba `py -3.14 -X utf8 deploy.py rollback` vraća prethodni HTML i provjerava prethodno izdanje na obje adrese bez prepisivanja povijesti Gita.

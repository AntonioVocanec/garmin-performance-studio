# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Garmin Performance Studio osobni je alat za trkača koji na mobitelu i računalu povezuje trening, zdravlje, oporavak i prehranu. Na mobitelu brzo provjerava stanje i bilježi doživljaj treninga. Na većem zaslonu uspoređuje trčanja, dionice i trendove.

## Product Purpose

Korisnik treba moći pronaći određeni trening, razumjeti što je zabilježeno, usporediti rezultat s prijašnjim treninzima i vidjeti na kojim se podacima temelji svaka procjena.

## Operating Context

U Pregledu se bira dan. U odjeljku Trening & Load korisnik bira aktivnost, gleda Analizu trčanja i uspoređuje dionice sata. Prehrana, Laboratorij i Moj profil imaju svoje postupke pregleda i uređivanja. Studio koristi lokalnu arhivu Garmina, planove iz Runne i zapise korisnika. Uobičajeni su i treninzi na traci, intervali, duga trčanja i više aktivnosti istog dana.

## Capabilities and Constraints

- Garmin je izvor samo za čitanje. Provjeriti pripadnost podataka računu, arhivi i aktivnosti. Privatni zapisi ostaju izvan Gita, zapisnika i primjera.
- Razlikovati izvornu vrijednost, procjenu, nulu, privremeno nedostupan podatak i potvrđeni izostanak mjerenja. Bez izmišljenih putanja ili zamjenskih mjerenja.
- Uspoređivati samo usklađene osi. Izvorne dionice ostaju čitljive i kad se njihov zbroj razlikuje od sažetka.
- Na AI sažetku pokazati izvor. Prije osjetljivog slanja, spremanja ili brisanja jasno pokazati posljedicu i omogućiti potvrdu ili odustajanje.

## Brand Commitments

Ime je Garmin Performance Studio. Koristiti izravan, prirodan hrvatski i dosljedne nazive iz aplikacije. Korisnik bira svijetlu ili tamnu temu bez promjene položaja i smisla kontrola.

## Evidence on Hand

Ugovori i postupci su u APP_SHELL.md, PREGLED_V1.md i RUN_ANALYSIS_V2.md. U provjerama koristiti sintetičke primjere iz tests/e2e i lokalnu izdvojenu bazu.

## Product Principles

1. Najprije prikaži podatak potreban za odluku i omogući provjeru njegova izvora.
2. Sačuvaj odabrani dan, aktivnost i korisnikov rad tijekom dopune podataka.
3. Koristi stvarne nazive kontrola, duge nazive treninga i realna ograničenja podataka u provjerama.
4. Kad nešto nije dostupno, reci što nedostaje i ponudi siguran sljedeći korak.

## Accessibility & Inclusion

Svi važni postupci moraju raditi dodirom i tipkovnicom. Provjeriti redoslijed fokusa, vidljiv fokus, nazive kontrola, obavijesti čitaču zaslona, čitljivost u obje teme, smanjeno kretanje i uske zaslone. Status se mora moći razumjeti i bez boje.

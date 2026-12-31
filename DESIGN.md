---
name: Garmin Performance Studio
description: Osobni dnevnik trčanja, zdravlja, oporavka i prehrane u dvije tople teme.
colors:
  action: "#f3a5b6"
  action-light: "#892e4c"
  on-action: "#31101b"
  on-action-light: "#fff9fb"
  bg: "#171716"
  bg-light: "#f1f0ec"
  panel: "#222220"
  panel-light: "#fffefa"
  raised: "#2c2c29"
  raised-light: "#f6f5f1"
  selected: "#353532"
  selected-light: "#e2e1da"
  edge: "#3b3b37"
  edge-light: "#d9d8d1"
  stroke: "#64635d"
  stroke-light: "#a4a39c"
  ink: "#f7f6f1"
  ink-light: "#22221f"
  soft: "#bbb9b0"
  soft-light: "#5f5e56"
  focus: "#a6d4ff"
  focus-light: "#174d87"
  green: "#94d4ad"
  green-light: "#22623f"
  rose: "#ff9e99"
  rose-light: "#a03534"
  violet: "#c4b5fc"
  violet-light: "#62439b"
  yellow: "#efc37f"
  yellow-light: "#7d4d0c"
  teal: "#81d6cb"
  teal-light: "#00665f"
  blue: "#95c7f5"
  blue-light: "#20568a"
  bluegrey: "#a3bacc"
  bluegrey-light: "#425e72"
typography:
  value:
    fontSize: "clamp(1.625rem, 3cqi, 2.25rem)"
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: "-0.035em"
  title:
    fontSize: "clamp(1.375rem, 2vw, 1.75rem)"
    fontWeight: 630
    letterSpacing: "-0.035em"
  section:
    fontSize: "1.25rem"
    fontWeight: 600
    letterSpacing: "-0.025em"
  lead:
    fontSize: "1.125rem"
    fontWeight: 650
    letterSpacing: "-0.035em"
  body:
    fontFamily: '"DM Sans Variable", system-ui, sans-serif'
    fontSize: "0.9375rem"
    fontWeight: 450
    lineHeight: 1.5
  label:
    fontSize: "0.8125rem"
    fontWeight: 600
  caption:
    fontSize: "14px"
    fontWeight: 520
    lineHeight: 1.32
rounded:
  control: "9px"
  filter: "10px"
  selection: "11px"
  card: "14px"
  dialog: "16px"
  circle: "50%"
spacing:
  space-2: "8px"
  space-tight: "10px"
  space-3: "12px"
  space-panel: "14px"
  space-4: "16px"
  space-5: "20px"
  space-6: "24px"
components:
  primary:
    backgroundColor: "{colors.action}"
    textColor: "{colors.on-action}"
    rounded: "{rounded.control}"
    padding: "8px 15px"
  primary-light:
    backgroundColor: "{colors.action-light}"
    textColor: "{colors.on-action-light}"
  theme:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.bg}"
    rounded: "{rounded.circle}"
    size: "44px"
  filter:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink}"
    rounded: "{rounded.filter}"
    padding: "0 12px"
  search:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink}"
    rounded: "{rounded.filter}"
    padding: "0 12px"
  selection:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink}"
    rounded: "{rounded.selection}"
    padding: "4px 11px"
  tabs:
    textColor: "{colors.soft}"
    padding: "0 3px"
  metrics:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink}"
    rounded: "{rounded.card}"
  mode:
    backgroundColor: "{colors.raised}"
    rounded: "{rounded.filter}"
    padding: "3px"
  mode-selected:
    backgroundColor: "{colors.selected}"
    textColor: "{colors.ink}"
---

# Design System: Garmin Performance Studio

## Overview

**Creative North Star: "Dnevnik trčanja"**

Trkač brzo vidi rezultat, a zdravlje, oporavak i prehrana daju mu kontekst.

Svijetla podloga ima boju kamena, tamna boju ugljena. Promjena teme čuva odabir.

**Key Characteristics:**

- Jedno pismo za naslove, brojke i bilješke.
- Tanke razdjelnice između očitanja.
- Boja označava radnju, stanje ili niz podataka.

## Colors

[Paleta](frontend/src/studioPalette.css) koristi iste varijable `--ui-…` u obje teme. Ovdje `-light` označava svijetlu inačicu.

### Primary

Ružičastu ili boju vina (`action`) upari s tekstom `on-action`. Plavi obris označava fokus.

### Secondary

Zelena označava tempo, crvena puls, ljubičasta snagu, oker visinu i tirkizna izvedenu brzinu. Zone sežu od plavosive do crvene. Putanja i legenda prate temu karte.

### Neutral

Razlikuj glavna očitanja (`panel`), dodatna (`raised`) i odabir (`selected`). Broj koristi `ink`, jedinica `soft`.

## Typography

DM Sans Variable učitaj lokalno. Za usporedbe koristi `tabular-nums`.

### Hierarchy

- **Rezultat** (`value`) vodi pogled, uz manju jedinicu na istoj osnovnoj crti.
- **Naslovi** (`title`, `section`, `lead`) imaju zbijenija slova.
- **Tekst** (`body`) prati rezultat. Za status koristi `label`, za naziv očitanja `caption`.

## Layout

U prikazu Trening & Load lijevi stupac zauzima 210 px, odnosno 188 px od 1041 do 1240 px. Do 1040 px alati prelaze iznad donje navigacije. Do 540 px datum je u drugom retku.

Mreža ima četiri stupca, do 750 px širine spremnika dva, do 259 px jedan. Razmaci su 8–12 px u kontrolama i 14–24 px u većim cjelinama.

## Elevation & Depth

Kartice su ravne. Dijalozi zatamnjuju pozadinu i dodaju sjenu (`--ui-popup`).

## Shapes

[Kontrole](frontend/src/studioDesign.css) su manje zaobljene od kartica i dijaloga. Mreža ima zaobljeni rub i ravne razdjelnice od 1 px.

## Components

- **Gumbi.** Glavna radnja u Pregledu visoka je barem 44 px. Kružni prekidač teme prikazuje sunce ili mjesec.
- **Izbornik trčanja.** Uz naziv stoje datum i vrijeme. Nedostupne strelice su prigušene. Pogreška dohvata nudi ponovni pokušaj.
- **Navigacija.** Odabir u bočnom izborniku ima ispunu i deblji tekst, u donjem izborniku i karticama crtu od 2 px.
- **Očitanja.** Udaljenost, vrijeme, tempo i prosječni puls imaju najveće brojke. Cijelo polje otvara pojedinosti. Pokazivač i fokus mijenjaju podlogu.
- **Prijelazi.** Boje se mijenjaju tijekom 140 ms uz `ease-out`, a uz smanjeno kretanje odmah.

## Do's and Don'ts

### Do:

- **Do** — Sačuvaj redoslijed kontrola u obje teme.
- **Do** — Uz procjenu omogući provjeru izvora.
- **Do** — Provjeri obris fokusa od 2 px i uz rub mreže.

### Don't:

- **Don't** — Ne prikazuj nedostupno mjerenje kao nulu.
- **Don't** — Ne označavaj stanje samo bojom.
- **Don't** — Ne dodaj sjenu svakoj ćeliji.

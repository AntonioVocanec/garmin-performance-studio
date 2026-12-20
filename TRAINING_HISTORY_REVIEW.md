# Training history review

Timeline windows are local to **Trening kroz vrijeme** and share one selection for recorded load, running distance and pace. Verified zero activity and an unknown archive day are different. Running Economy remains a measured series: on a confirmed completed rest day, a solid green connector retains the exact source date and is excluded from measured statistics.

Napredak starts at 90 days with weekly points; this is local to the card. Other charts keep their own defaults. The VO₂ graph starts at seven days. It can read an existing same-account annual archive without writing to it or contacting Garmin. Without that archive it uses the normal dashboard series and does not claim a year of coverage. Confirmed rest can join measurements in the shorter windows; missing calendar dates are never new measurements.

Running Tolerance and Endurance Score show a same-date chooser only when an actual measurement is selected. Browsing the chart does not select an arbitrary activity. The blue A and purple B labels identify the same activities in the key and per-split differences for pace and HR. The activity comparison uses existing exact kilometer derivatives and local detail only; unsupported or missing data are not inferred. Garmin watch ratings are separate from notes/manual input and may legitimately be zero. The compact line under the activity title keeps the original feeling and a neutral 0/10; the optional effort explanation works on tap and keyboard focus.

An optional private Chronic Load snapshot supports up to 365 dated observations outside the checkout. The green band remains **Studio’s estimate (0.8–1.5×)**, not an official Garmin threshold. The Acute, Chronic and Load Ratio sources remain independent. Missing observations stay blank; a snapshot is not something the app automatically fetches. Optional read-only native history and Acute snapshots are supplied through their private path settings; no snapshots or account data belong in the repository.

**Moja izvedba → Popunjavanje arhive** exposes a separate one-time archive option. Status is passive and does not enroll any account. Explicit Start is required. Requests are serial and bounded (at most 48 reserved per UTC day and at least 20 seconds apart), use the existing Garmin session, and never force authentication. The viewer does not automatically request missing comparison details. Do not run overlapping historical jobs against the same source.

The mocked browser suite uses the built frontend. Build with pnpm build, then run pnpm exec playwright test -c playwright.training-history.config.ts. Test data are synthetic; no production archives or provider credentials are required.

## Rebuilding the scoped local review

The comparison shows one shared A/B date legend. Each kilometre reads pace and pulse in one aligned table, then states the A/B difference in words. The new date arrows move only the chart cursor; they do not change the Studio date. Missing values remain missing, and sparse visual connections do not create measurements or activity links.

The standalone Load Focus distinguishes Garmin's Load Ratio from Studio's running-only ratio and band. Annual Acute and Ratio charts only read already retained dates. Explicit Ratio archive filling remains bounded to 28 days and requires the optional, locally configured Garmin adapter. Chart view alone does not start filling. Hill and VO2 use separate, passive year readers; absent or invalid profile binding never exposes archives, and a missing series does not invent observations for the other.

After building, run pnpm exec playwright test -c playwright.chart-local-review.config.ts and pnpm exec playwright test -c playwright.nutrition-quantity-review.config.ts. Both use a loopback-only static server with no API proxy; browser tests use synthetic responses. Unit tests for the plotted ranges and archive readers use no live Garmin service. Optional private archives are not part of this checkout. Only training displays, their required readers, and the two quantity/declaration changes are in scope; Summary goals, optional energy, and USDA work are not included.

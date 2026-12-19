# Training history review

Timeline windows are local to **Trening kroz vrijeme** and share one selection for recorded load, running distance and pace. Verified zero activity and an unknown archive day are different. Running Economy remains a measured series: on a confirmed completed rest day, a dashed carried value retains the exact source date and is excluded from measured statistics.

Running Tolerance shows a same-date chooser only when an actual measurement is selected. Browsing the chart does not select an arbitrary activity. The activity comparison uses existing exact kilometer derivatives and local detail only; unsupported or missing data are not inferred. Garmin watch ratings are separate from notes/manual input and may legitimately be zero.

An optional private Chronic Load snapshot supports up to 365 dated observations outside the checkout. The green band remains **Studio’s estimate (0.8–1.5×)**, not an official Garmin threshold. The Acute, Chronic and Load Ratio sources remain independent. Missing observations stay blank; a snapshot is not something the app automatically fetches. Optional read-only native history and Acute snapshots are supplied through their private path settings; no snapshots or account data belong in the repository.

**Moja izvedba → Popunjavanje arhive** exposes a separate one-time archive option. Status is passive and does not enroll any account. Explicit Start is required. Requests are serial and bounded (at most 48 reserved per UTC day and at least 20 seconds apart), use the existing Garmin session, and never force authentication. The viewer does not automatically request missing comparison details. Do not run overlapping historical jobs against the same source.

The mocked browser suite uses the built frontend. Build with pnpm build, then run pnpm exec playwright test -c playwright.training-history.config.ts. Test data are synthetic; no production archives or provider credentials are required.

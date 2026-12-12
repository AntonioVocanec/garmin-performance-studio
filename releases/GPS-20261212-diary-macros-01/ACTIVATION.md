# Compact diary macronutrients

This release changes only the presentation of Moj dan and meal summaries. Reported carbohydrate amounts use completed whole grams. Other values and targets use nearest whole grams. Small positive amounts that would display as zero use < 1 g. Existing source selection, full-precision progress ratios, targets, recipes and trends remain unchanged.

A populated meal with no recorded fiber shows 0 g in the compact view. Missing source data stays unknown in details and in the underlying records. An empty unconfirmed day keeps its missing reading. Tap Vlakna to see the breakdown. Kako se računa? explains the carbohydrate figures.

Verification used the isolated QA worktree with synthetic entries and mocked external providers. Chromium ran in two disjoint groups to isolate shared settings tests. A pre-existing local analytics test used temporary QA-only assertions for the current text and rounded diary display. Unrelated local changes remain outside the commit. The previous installation's local decimal formatting on the daily card is superseded by this change.

No backend restart or database migration. Release resources were verified over both production origins. The production smoke check reads the daily totals, selected meal, its summary dialog, a historical fiber breakdown and trend data without posting changes. Mobile widths 320, 360 and 390 px and desktop 1366 px were exercised in browsers. Physical Android remains open.

The release backup includes the prior source, static resources, SQLite online snapshot and deploy.py. For a UI rollback run py -3.14 deploy.py rollback from the release backup folder, then verify both origins against the preceding manifest. Keep additive hashed assets and live user data. Do not restore SQLite for a UI rollback.

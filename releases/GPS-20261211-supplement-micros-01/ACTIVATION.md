# Supplement micronutrient totals

Activated and verified on loopback and Tailscale. Both served all 108 expected resources and the recorded supplement contributions appeared in all four expected rows in Chromium. Private diary values remain local.

QA passed 15 supplement and 119 nutrition backend tests, six Chromium and six Firefox supplement scenarios, production build and typecheck (two existing warnings). The mobile row checks used 320 and 390 CSS pixels. Physical phone testing remains open.

SQLite integrity OK, zero foreign key violations. Compared 48 tables against the preactivation backup. Only runna_plan differed concurrently.

Rollback from the production root with the release backup's restart.ps1 -Rollback. This restores the previous Python implementation and frontend entry point and restarts the scheduled dashboard against the current database.

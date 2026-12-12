# Overview day release

Danas separates the Garmin seven-day HRV status from the single night and the personal reference. The daily activity goals keep their original units and periods. Training opens with the selected day, completed activities, watch-only reviews and a concise comparison with the previous day’s load. Recovery puts the visual history first, with optional previous-day activities by date and ID. Laboratory retains detailed provenance and statistics.

The Overview resolves an absent Runna distance only when the calendar title suffix agrees with the instruction header. It adds confirmed missing totals from the listed runs to the corresponding seven- and fourteen-day windows, leaving remaining gaps as gaps. Paces stay with their steps. The underlying calendar archive and other modules are unchanged.

The release was rebuilt and retested on top of the verified supplement gallery. Isolated QA passed 314 Python tests, Svelte type checking (two existing camera warnings), Vite production build, 101 targeted Chromium scenarios including seven widths from 320 to 1920 and 13 targeted Firefox scenarios. These counts are not a full Playwright suite. Physical phone testing remains open.

On both origins we checked the HTML and every build resource, health, Overview sections, actual calendar blocks and link, watch ratings, date, recovery, scroll to the footer and Back/Forward. No new HTTP or console errors were observed. A previous-build browser tab retained its selected day, navigation and lazy reports. All existing hashed assets remain. SQLite integrity and foreign keys passed. Only five activity review cache timestamps changed, with all review IDs and watch and manual ratings preserved.

The manifest records committed source hashes, with activeOverlaySha256 recording pre-existing working-copy differences including the two files with separate local hunks. Only the Overview patch was staged for the application commit. No backend restart or database migration was necessary.

For rollback from this release run py -3.14 deploy.py rollback inside backups/GPS-20261212-overview-01. Verify both origins against the previous manifest. Keep the active database and additive assets. For source rollback check and reverse only the saved candidate.patch, preserving independent work.

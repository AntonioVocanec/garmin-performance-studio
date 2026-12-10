# Production observability and maintenance

Local diagnostics are written beside the database in garmin-dashboard.diagnostics.json every 60 s. Open locally. Counters span the current process. The latest 64 slow operations or errors include a generated request ID; the response carries X-Request-ID. Routes are registered templates. No query strings, user payloads, photographs, exception text or tokens are captured. SQLite and health phases use 250 ms, API and response header times 1 s. Fetch counts, direct HTTP and MCP tool calls are distinct. SDK-internal network attempts are not visible at the adapter. Worker occupancy and cooldown durations are sampled. A complete dashboard counts all six critical groups; forced dashboard requests count requests reaching the server.

## Storage and recovery

The dry run in benchmark.json lists every periodic backup with timestamp, size, retention reason or candidate status, plus release/manual directories and QA totals. Keep the latest copy, one daily for 14 days, one weekly for 12 weeks and one monthly for 12 months. Keep release packages and paired database snapshots until both the current release and its fallback have been independently restored. Keep manually named backups pending owner review. Keep QA databases until the associated investigation closes; review reproducible test traces after 14 days. The report never deletes. Automatic backups run on startup and every 24 h of continuous uptime. The former unconditional 14-file pruning could evict multiple recovery points on a restart-heavy day; pruning has been disabled. Space will grow until a reviewed cleanup is performed. Frontend assets of prior versions remain available to open clients.

The latest periodic backup was restored by SQLite online backup into an isolated database, checked for integrity, foreign keys, schema version and matching health and photo row counts. On this restored database a second writer held BEGIN IMMEDIATE for about 400 ms. The archive spent 445 ms waiting for the SQL write lock, 0.28 ms executing the batch and 2.7 ms committing. This does not establish the cause of the historical 5.28 s incident. Device-level disk I/O was not traced. Backup duration and the process lock are now measurable.

## Browser and Garmin

The regression suite used isolated data. An additional resume test first failed on the previous UI with an expired dashboard snapshot. The final UI makes one ordinary date-keyed read on visible resume and reuses a fresh snapshot. An open modal prevents background refresh from interfering with a draft. The PWA test exercised cold and warm starts, offline and online navigation, reconnect with an open draft and service-worker cache separation. The release smoke also kept an old tab and unsaved quantity open across activation and requested a lazy chunk before reloading. Regression coverage includes failed lazy imports. Real-world multi-day distributions and physical midnight/background behavior are still open. No intentional Garmin rate-limit stress on production.

## Physical Android protocol

1. Use a test diary on Wi-Fi. Open the installed app cold and warm, visit Overview, Training, Lab and Nutrition, then switch between two dates.
2. Open Add entry, type a quantity with the physical keyboard visible and verify both save controls remain reachable. Background the app and confirm date and draft on return.
3. Open meal actions, cancel camera capture once, then take a photo. Return from the camera, verify automatic closure and thumbnail. Add two more photos, swipe through them, replace and remove one.
4. Disable Wi-Fi, enable cellular with Tailscale, disconnect during a download, reconnect and retry. Confirm the same date, no duplicate photo or entry and successful navigation.
5. Leave the app in the background beyond cache expiry and across midnight. Check the selected date, freshness of Garmin summaries and that resuming repeatedly does not start repeated calls.

## Release

Rollback: stop the Garmin Performance Studio scheduled task and its verified child listener, restore previous backend sources and index from the release backup, restart the task and verify health on loopback and Tailscale. Preserve the active database. The schema remains 18. Aggregate timing comparison and full storage dry run are in benchmark.json.

# GPS-20261212-fiber-01

Activated from 8117fcd67dd060aaf156900531c08a1186b90342 on the activity-duration installation. The deployment manifest includes hashes of pre-existing local overrides. The deployed DailyEnergyCard keeps the existing local precision override for recorded carbohydrates. No schema change or rewriting of frozen nutrition data.

## Scope

Strict totals still require complete nutrient data. For display, fiberInfo retains known amounts per ingredient and per log entry, including zero and estimates. Incomplete recipes resolve frozen version ingredients and prepared batch quantities in bounded queries. They retain a lower-bound label. Only complete days enter target differences. Active plans retain planner semantics and recorded-only analyses exclude them. No additional external calls.

## Verification

- 313 Python tests passed. Typecheck passed with two existing PhotoSourceActions warnings. Production build passed.
- Full Chromium rerun passed in two disjoint groups (307 and 11), with profile and supplement tests isolated to prevent collisions on shared fixtures. Targeted Firefox passed 18 tests. Checked 320, 360, 390 and 1366 px.
- Updated stale test expectations for navigation order and the active shell cache. An uncommitted local analytics test previously expected obsolete carbohydrate text. The QA-only assertions exercised recorded grams and denominator, source caveat and previous diary link. The existing local file was preserved.
- Production read-only checks covered two previously affected dates, ingredient explanations and the trend chart on both origins. The verification file records hashes checked through both origins and database results. Background synchronization changed timestamps only. Physical Android remains open.
- Chromium cold page median, 390 px, synthetic partial recipe, mock dashboard, fresh browser contexts without service workers, one warmup then seven runs. Navigation to visible fiber text was 284.2 to 291.9 ms for the diary, 390.5 to 395.2 ms for the trends metric. These timings exclude waiting for charts or all network requests. Local service medians over 40 reads were 6.45 to 9.94 ms for one diary and 45.00 to 40.78 ms for a 90-day recorded window. One additional batched query per measured read. No claim of a speedup.

## Recovery

Under backups/GPS-20261212-fiber-01, restart.ps1 -Rollback restores the previous Python service and frontend entry points, then restarts the scheduled application. Keep hashed assets for open tabs. Check health and previous manifest on both origins. Do not restore the database for a UI rollback. The SQLite online backup is retained separately.

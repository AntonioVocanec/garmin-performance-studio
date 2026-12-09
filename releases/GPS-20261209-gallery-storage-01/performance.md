# Meal gallery storage and release verification

Production release `GPS-20261209-gallery-storage-01`. The isolated database used schema 18 and the deployed meal-photo mutation path. Each meal held up to three photographs. The three generated JPEG patterns had 81,825, 109,048 and 177,344 bytes. Thumbnail sizes ranged from 3,303 to 3,857 bytes. Source dimensions and target sizes were based on aggregate lengths and dimensions of three production photos. No personal photographs were used to seed the benchmark.

Each latency cell is p50 / p95 in milliseconds from 20 samples per tier. UI timings include the automated interaction on local Chromium at 390 px, changing to a different seeded date per iteration. Gallery time ends after image decode. Upload and removal timings cover local service processing and SQLite, excluding camera, client compression and network transfer. Each backup was timed once. The original deployed UI was used across tiers for comparability. The candidate was also measured independently at 10,000.

| Operation | 1,000 | 5,000 | 10,000 |
|---|---:|---:|---:|
| Diary in browser | 19.4 / 21.1 | 19.0 / 19.9 | 19.6 / 23.1 |
| Open gallery | 11.2 / 12.2 | 11.2 / 12.9 | 13.8 / 37.6 |
| Diary service | 3.4 / 3.6 | 3.4 / 3.7 | 4.3 / 5.0 |
| Metadata lookup | 2.4 / 2.5 | 2.4 / 2.7 | 2.7 / 3.7 |
| Thumbnail read | 2.4 / 2.6 | 2.4 / 2.6 | 3.2 / 5.0 |
| Full JPEG read | 2.4 / 2.7 | 2.5 / 2.9 | 3.1 / 3.7 |
| Photo upload | 11.5 / 12.5 | 21.9 / 24.5 | 38.1 / 68.1 |
| Photo removal | 9.0 / 9.5 | 18.4 / 20.2 | 33.3 / 43.5 |
| Upload transaction through commit and close | 7.4 / 8.1 | 17.9 / 20.0 | 32.3 / 61.3 |
| Health archive write | 7.9 / 8.2 | 16.3 / 18.7 | 27.4 / 48.7 |
| Health archive with simultaneous photo write | 8.0 / 8.8 | 16.3 / 18.1 | 27.6 / 39.1 |
| Photo with simultaneous health archive write | 18.3 / 19.5 | 36.8 / 40.7 | 67.5 / 195.3 |
| SQLite bytes | 127,877,120 | 637,845,504 | 1,275,346,944 |
| Online backup, seconds | 0.55 | 3.00 | 7.88 |

For every diary operation SQLite was configured to deny reading either JPEG column. All diary reads succeeded. The query plan used the existing date index. Online backups passed integrity, foreign key and expected photo count checks at each tier. Local write and backup time increased with size. Concurrent health archiving at 10,000 reached 199.8 ms maximum, and photo writes reached 232.1 ms in that scenario. Benchmarks do not isolate filesystem, antivirus, scheduler or disk cache effects. No change to SQLite storage or journaling was required.

On the final build at 10,000 photos, browser diary p50/p95 were 18.6/21.4 ms and gallery p50/p95 were 13.0/15.4 ms. A separate controlled Chromium run used 200 ms network latency and 64,000 bytes/s download. The existing thumbnail decoded at 76 ms and the full image was ready at 1,562 ms. Exactly one full JPEG was requested, with zero movement of the pager. Both browsers passed a separate forced failure, thumbnail fallback and local retry test.

## Cache and long session

Private revalidation uses different ETags for the original and thumbnail. Revalidation checks existence by ID before returning an empty 304. A replacement gets a new ID and a deleted ID returns 404/no-store. A browser cache populated before this release may follow the previous 24-hour freshness directive until expiration. The gallery references ordinary HTTP URLs and upload decoding closes its ImageBitmap. The service worker bypasses API resources.

Chromium cycled through the three photos and closed the dialog 120 times (360 full-image presentations). After forced GC, cycles 10/40/80/120 had exactly 1,406 live elements, 115 event listeners and zero mounted dialog images each. JS heap rose from 3.97 to 4.28 MiB. Combined renderer/GPU private memory was 83.3 / 107.7 / 93.8 / 122.7 MiB. This aggregate includes browser allocations and cannot isolate decoded image memory. The session recorded six HTTP 200s and eleven 304s for image requests. No page errors were recorded.

## Physical Android check

The Android peer was offline and ADB unavailable. Mobile viewport and touch emulation exercised the UI. Tailscale production checks originated on the Windows host. For on-device QA use a test account or an isolated diary.

1. Open a meal on Wi-Fi. Launch the camera, cancel, then reopen it, take a photo and return. Confirm the same date and meal are selected and the thumbnail appears after the picker closes.
2. Add two more pictures from the phone gallery to the same meal. Background and resume the app once. Open all three thumbnails and swipe between them.
3. On cellular with Tailscale enabled, open an uncached photo, interrupt connectivity during download, reconnect and tap the local retry. Confirm the thumbnail stays in place.
4. Replace one picture, remove another and reopen the diary. Confirm the expected order, count and original are shown.
5. On a slow connection start an upload, close the dialog and switch dates. Confirm the saved photo appears only on its original meal and date after returning.

## Release verification

204 backend tests and 16 browser tests per engine passed. Svelte typecheck reported zero diagnostics. The production build completed with the existing ECharts size warning. Four read-only production smoke tests covered the main modules and opened a real photo. All 61 manifest files matched via loopback and Tailscale. The backup and active database agreed across 30 nutrition tables. Tests and synthetic photos were isolated from production. Rollback assets, previous route code and a verified pre-activation database copy are kept under the project backup directory for this release. Restore the prior source and index for application rollback, preserving current user writes.

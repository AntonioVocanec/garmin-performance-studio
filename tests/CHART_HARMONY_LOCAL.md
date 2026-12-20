# Isolated chart harmonization review

Run the static build and the fixture-only browser suite from this checkout:

```sh
node node_modules/vite/bin/vite.js build
node node_modules/@playwright/test/cli.js test -c playwright.chart-local-review.config.ts
node --experimental-strip-types --test tests/economy-rest-lines.test.mjs tests/vo2-standard-ratings.test.mjs tests/tolerance-run-links.test.mjs
```

The test server only reads the local build, listens at `127.0.0.1:8897`, and does not forward API requests. Only Playwright fixtures can satisfy those requests. Do not run these scenarios against a live Studio or against the Vite development proxy.

This branch keeps the older review layout and explicitly ports the pieces whose existing dependencies are tracked: chart activity selection and local caching, Running Economy, Running Tolerance, Endurance Score, VO₂ Max bands and reference, Hill Score at the branch's existing 7/28/90 days, comparisons, load trends, Training Status styling, and the below-chart Napredak card. The standalone Load Focus/Acute/Ratio experience and annual Hill are not on this branch; their deployed look and behavior depend on separate earlier unpublished sources. No generated/deployed assets, configuration, local archives, user data or SQLite files belong in this review.

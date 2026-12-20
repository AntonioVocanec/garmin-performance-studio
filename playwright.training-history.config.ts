import {defineConfig,devices} from '@playwright/test';

export default defineConfig({
  testDir:'./tests/e2e',
  testMatch:[
    'chronic-studio-band.spec.ts','comparison-km-local-first.spec.ts','economy-rest-days.spec.ts',
    'full-run-archive.spec.ts','native-review.spec.ts','performance-timeline-window.spec.ts',
    'tolerance-run-links.spec.ts','trend-window-local-controls.spec.ts',
    'activity-watch-header.spec.ts','comparison-splits.spec.ts','economy-rest-lines.spec.ts',
    'endurance-date-scope.spec.ts','napredak-prerequisite.spec.ts','split-readable-deltas.spec.ts',
    'split-series-token-colors.spec.ts','tolerance-date-scope.spec.ts','vo2-confirmed-rest.spec.ts',
    'vo2-annual-offline.spec.ts','vo2-integration.spec.ts',
  ],
  workers:2,
  use:{baseURL:'http://127.0.0.1:48985'},
  projects:[{name:'chromium',use:{...devices['Desktop Chrome']}}],
  webServer:{
    // Vite preview inherits the dev API proxy. Serve files only; unmocked API calls must fail locally.
    command:'py -3.14 -m http.server 48985 --bind 127.0.0.1 --directory dist',
    url:'http://127.0.0.1:48985/',reuseExistingServer:false,timeout:20000,stderr:'ignore',
  }
});

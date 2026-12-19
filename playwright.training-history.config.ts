import {defineConfig,devices} from '@playwright/test';

export default defineConfig({
  testDir:'./tests/e2e',
  testMatch:[
    'chronic-studio-band.spec.ts','comparison-km-local-first.spec.ts','economy-rest-days.spec.ts',
    'full-run-archive.spec.ts','native-review.spec.ts','performance-timeline-window.spec.ts',
    'tolerance-run-links.spec.ts','trend-window-local-controls.spec.ts',
  ],
  workers:2,
  use:{baseURL:'http://127.0.0.1:48985'},
  projects:[{name:'chromium',use:{...devices['Desktop Chrome']}}],
  webServer:{
    command:'node node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port 48985 --strictPort',
    url:'http://127.0.0.1:48985/',reuseExistingServer:false,timeout:20000,
  }
});

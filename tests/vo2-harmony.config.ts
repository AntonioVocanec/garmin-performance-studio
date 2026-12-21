import {defineConfig,devices} from '@playwright/test';
import {join} from 'node:path';
const python=join(process.env.LOCALAPPDATA!,'Python/pythoncore-3.14-64/python.exe');
export default defineConfig({testDir:'./e2e',testMatch:['vo2-confirmed-rest.spec.ts','vo2-annual-offline.spec.ts','vo2-standard-ratings.spec.ts','vo2-integration.spec.ts','vo2-date-controls.spec.ts'],
  timeout:25000,workers:3,reporter:'line',outputDir:'../.vo2-proof-results',
  use:{...devices['Desktop Chrome'],baseURL:'http://127.0.0.1:18237',serviceWorkers:'block',reducedMotion:'reduce',screenshot:'off',trace:'off',video:'off'},
  webServer:{command:'"'+python+'" -B -m http.server 18237 --bind 127.0.0.1 --directory ../.vo2-proof-dist',url:'http://127.0.0.1:18237/',timeout:20000,reuseExistingServer:false,stdout:'ignore',stderr:'ignore'}});


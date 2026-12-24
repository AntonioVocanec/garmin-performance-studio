import {defineConfig,devices} from '@playwright/test';
const port=8897,baseURL='http://127.0.0.1:'+port;
export default defineConfig({testDir:'./tests/e2e',testMatch:['mcp-hill-local-refresh.spec.ts','hill-score.spec.ts','endurance-date-scope.spec.ts','pulse-ox.spec.ts','pulse-profile-summary.spec.ts','pulse-report-dates.spec.ts','ecg-explicit-detail-recovery.spec.ts','ecg-recorded-positions.spec.ts','ecg-training.spec.ts','mcp-pulse-ox-local-hourly.spec.ts'],workers:2,timeout:45000,expect:{timeout:8000},reporter:'line',outputDir:'./test-results/mcp-integrated',use:{...devices['Desktop Chrome'],baseURL,serviceWorkers:'block',video:'off',trace:'off',screenshot:'off',launchOptions:{args:['--disable-background-networking','--disable-quic','--proxy-server=http://127.0.0.1:9','--proxy-bypass-list=<-loopback>;127.0.0.1:'+port]}},webServer:{command:'node tests/chart-review-static.mjs',url:baseURL+'/',timeout:20_000,reuseExistingServer:false}})



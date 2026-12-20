import {defineConfig,devices} from '@playwright/test'
const port=8897,baseURL='http://127.0.0.1:'+port
export default defineConfig({testDir:'./tests/e2e',testMatch:[
 'economy-rest-lines.spec.ts','economy-rest-days.spec.ts','tolerance-run-links.spec.ts','tolerance-date-scope.spec.ts','endurance-date-scope.spec.ts',
 'vo2-standard-ratings.spec.ts','vo2-confirmed-rest.spec.ts','vo2-annual-offline.spec.ts','vo2-integration.spec.ts','progress-panel-port.spec.ts',
 'chart-git-*.spec.ts','comparison-git-*.spec.ts','hill-load-harmony.spec.ts','hill-git-*.spec.ts',
 'comparison-compact-legend.spec.ts','training-status-history.spec.ts','performance-timeline-fill.spec.ts','hill-harmony-port.spec.ts','comparison-splits.spec.ts','split-readable-deltas.spec.ts','split-series-token-colors.spec.ts',
 ],workers:1,timeout:45000,expect:{timeout:8000},reporter:'line',outputDir:'./test-results/chart-local-review',
 use:{...devices['Desktop Chrome'],baseURL,serviceWorkers:'block',video:'off',trace:'off',screenshot:'off',
 launchOptions:{args:['--disable-background-networking','--disable-quic','--proxy-server=http://127.0.0.1:9','--proxy-bypass-list=<-loopback>;127.0.0.1:'+port]}},
 webServer:{command:'node tests/chart-review-static.mjs',url:baseURL+'/',timeout:20_000,reuseExistingServer:false}})

import {defineConfig,devices} from '@playwright/test';
const port=8899,baseURL='http://127.0.0.1:'+port;
export default defineConfig({testDir:'./tests/e2e',testMatch:['mcp-pulse-ox-local-hourly.spec.ts'],workers:2,timeout:45000,expect:{timeout:8000},reporter:'line',outputDir:'./test-results/mcp-local-pulse',use:{...devices['Desktop Chrome'],baseURL,serviceWorkers:'block',video:'off',trace:'off',screenshot:'off',launchOptions:{args:['--disable-background-networking','--disable-quic','--proxy-server=http://127.0.0.1:9','--proxy-bypass-list=<-loopback>;127.0.0.1:'+port]}},webServer:{command:'node tests/mcp-review-static-8899.mjs',url:baseURL+'/',timeout:20_000,reuseExistingServer:false}})





import {defineConfig} from '@playwright/test';
import base from './playwright.config';
import path from 'node:path';

// Both builds use the same local API code, with separate synthetic archives.
const server = (port:number, previous = false) => ({
  command: previous
    ? 'py -3.14 -c "import server,uvicorn; server.ROOT=server.ROOT / \'tmp\' / \'compare\'; uvicorn.run(\'app:app\',host=\'127.0.0.1\',port=8879)"'
    : 'py -3.14 server.py',
  url: 'http://127.0.0.1:'+port+'/',
  env: {
    GARMIN_DASHBOARD_HOST:'127.0.0.1', GARMIN_DASHBOARD_PORT:String(port),
    GARMIN_DASHBOARD_DB_PATH:path.resolve('tmp/compare/'+port+'/bench.sqlite3'),
    GARMIN_DASHBOARD_BACKUP_DIR:path.resolve('tmp/compare/'+port+'/backups'),
    GARMIN_CONNECT_TOKEN_PATH:path.resolve('tmp/compare/empty'),
    GARMIN_PERSONAL_API_KEY:'', GARMIN_API_TOKEN:'', RUNNA_ICAL_URL:'', GARMIN_MCP_EXECUTABLE:'', OPENAI_API_KEY:'',
  },
  reuseExistingServer:false,
});
export default defineConfig({ ...base,
  metadata:{dualLoad:true}, use:{...base.use,trace:'off'}, workers:1, testDir:'./tests/performance', testMatch:'dual-load.spec.ts',
  webServer:[server(8878), server(8879,true)],
});

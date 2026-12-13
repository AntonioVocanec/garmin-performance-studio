import base from '../playwright.config';
import path from 'node:path';
import {randomUUID} from 'node:crypto';

// Each invocation uses a fresh database. Catalog/profile mutation suites run one file per server.
const scope=process.env.OVERVIEW_SCOPE??'overview';
const port=process.env.OVERVIEW_PORT??'8898';
const url='http://127.0.0.1:'+port;
const dir=path.resolve('tmp','overview-qa',randomUUID());
const isolated=['nutrition-calorie-goal','nutrition-meal-settings','nutrition-meal-text','nutrition'];
if(!['overview','wide',...isolated].includes(scope))throw Error('Unknown test scope');
const browser=process.env.OVERVIEW_BROWSER??'chromium';
if(browser!=='chromium' && browser!=='webkit' && browser!=='firefox')throw Error('Unknown browser');
export default {
  ...base, testDir:path.resolve('tests/e2e'), outputDir:path.join(dir,'output'),
  testMatch:scope==='wide'?'**/*.spec.ts':scope==='overview'?
    ['**/overview*.spec.ts','**/weather*.spec.ts','**/training-decision*.spec.ts']:['**/'+scope+'.spec.ts'],
  testIgnore:scope==='wide'?isolated.map(s=>'**/'+s+'.spec.ts'):[],
  use:{...base.use,baseURL:url}, projects:[{name:browser,use:{browserName:browser}}],
  fullyParallel:!isolated.includes(scope),
  webServer:{...base.webServer,cwd:process.cwd(),url,timeout:120000,env:{
    GARMIN_DASHBOARD_HOST:'127.0.0.1',GARMIN_DASHBOARD_PORT:port,
    GARMIN_DASHBOARD_DB_PATH:path.join(dir,'test.sqlite3'),
    GARMIN_DASHBOARD_BACKUP_DIR:path.join(dir,'backups')
  }}
};

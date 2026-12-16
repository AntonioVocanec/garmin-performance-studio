import { expect, test } from '@playwright/test';
import { mockDashboardApi } from './fixtures';

function response(score:number) {
  const days = Array.from({length:90}, (_,i)=>({
    date:new Date(Date.UTC(2026,1,1+i)).toISOString().slice(0,10), score,
    strength:12, endurance:27, vo2:51
  }));
  const activities = [1,2].map(n=>({
    key:'activity'+n, date:days[89].date, kind:'run', distance:400, gain:n*4, covered:400,
    profile:[0,n*4,n*4,n*4,n*4],
    climbs:[{start:0,length:100,gain:n*4,seconds:40,hr:122,bins:[[n*4,40,122]]}]
  }));
  return {
    ok:true, updated:'2026-05-01T10:00:'+score+'+02:00', refreshing:false,
    progress:null, retryAfter:0, issues:[], message:null, stale:false,
    snapshot:{start:days[0].date,end:days[89].date,days,activities}
  };
}

test('Hill Score keeps the selected activity while polling, pauses when closed and recovers after failure', async ({page})=>{
  await page.clock.install();
  await mockDashboardApi(page);
  let result:unknown = {...response(54),snapshot:null,updated:null,refreshing:true,progress:{done:4,total:12}};
  const calls:string[] = [];
  await page.route('**/api/analytics/hill-score**',route=>{
    calls.push(route.request().url());
    return result ? route.fulfill({json:result}) : route.abort();
  });
  await page.goto('/#hill-score');
  const root = page.locator('#hill-score-root');
  const refresh = root.locator('.hill-sync button');
  const score = root.locator('.hs-score b');
  const summary = page.locator('#hill-score-panel > summary');
  await expect(root).toContainText('4/12');
  await expect(root).not.toContainText('Ogledni podaci');
  await expect(refresh).toBeDisabled();
  result = response(55);
  await page.clock.fastForward(3000);
  await expect(score).toHaveText('55');
  await root.locator('.picker').selectOption('1');
  result = response(56);
  await refresh.click();
  await expect(score).toHaveText('56');
  expect(calls.at(-1)).toContain('force=true');
  await expect(root.locator('.picker')).toHaveValue('1');
  await expect(root.locator('.segment')).toContainText('+8 m');
  await summary.click();
  const n=calls.length;
  await page.clock.fastForward(62000);
  expect(calls.length).toBe(n);
  result = null;
  await summary.click();
  await expect(root).toContainText('Veza s aplikacijom nije dostupna');
  await expect(score).toHaveText('56');
  result = {...response(57), stale:true, message:'Privremeno nedostupno'};
  await page.clock.fastForward(32000);
  await expect(root).toContainText('Privremeno nedostupno');
  result = response(58);
  await page.clock.fastForward(62000);
  await expect(score).toHaveText('58');
  await expect(root).not.toContainText('Privremeno nedostupno');
});

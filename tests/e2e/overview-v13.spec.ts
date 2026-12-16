import {test,expect} from '@playwright/test';
import {mockDashboardApi,dashboardPayload} from './fixtures';
import {batteryAt,distribution,trend} from '../../frontend/src/overview/personal13';
import type {Snapshot} from '../../frontend/src/overview/day';

const date='2026-12-13';
const entries=[{name:'Prvi',time:'07:30',ml:884,seconds:2320,id:'18',sport:'running',indoor:false,sauna:false},
  {name:'Drugi',time:'15:45',ml:745,seconds:2540,id:'19',sport:'running',indoor:false,sauna:false}];
test.use({serviceWorkers:'block',reducedMotion:'reduce'});
test('V1.3 · independent reference, missing days and time buckets',()=>{
  expect(distribution([0,5,10,15,20,25,30,35,40,45,50])).toEqual({days:11,low:10,median:25,high:40});
  const data=dashboardPayload(date);
  const recent=Array.from({length:35},(_,i)=>({date:new Date(Date.parse(date)-i*86400000).toISOString().slice(0,10),hrv:i<3?40:65,levels:[[0,60]]}));
  const s={payload:data} as unknown as Snapshot;
  Object.assign(data.normalized,{recoveryTrends:recent,overviewBatteryHistory:recent});
  expect(trend(s,'hrv',40).streak).toBe(3);
  expect(batteryAt(s,'00:10')?.days).toBe(28);
  expect(batteryAt(s,'00:11')).toBeNull();
  Object.assign(data.normalized,{recoveryTrends:recent.slice(0,6)});
  expect(trend(s,'hrv',40).ref).toBeNull();
});
for(const width of [320,390,768,1440])test('V1.3 · choose an activity, history filters, secondary value and device settings '+width,async({page})=>{
  await page.clock.setFixedTime(new Date(date+'T18:00:00+01:00'));
  await mockDashboardApi(page,{expandedOverview:true});
  await page.route('**/api/dashboard?**',r=>{
    const p=dashboardPayload(date);
    const history=[1,2,3].map(n=>({date:'2026-12-'+(13-n),entries:[{...entries[0],id:String(n),ml:600,seconds:2400}]}));
    Object.assign(p.normalized,{overviewSweat:{date,ml:1629,covered:2,entries,history}});
    return r.fulfill({json:p});
  });
  await page.setViewportSize({width,height:844});await page.goto('/');
  await page.locator('[data-goal="1"]').click();
  const dlg=page.locator('#day-movement dialog[open]');
  await dlg.locator('.burn').nth(1).click();
  await expect(dlg.locator('section')).toContainText('Drugi');
  await expect(dlg.locator('section')).toContainText('900 ml/h');
  await expect(dlg.locator('.burn').nth(1)).toContainText('1.056 ml/h');
  await dlg.getByRole('button',{name:'90 dana'}).click();
  await dlg.getByRole('button',{name:'Bicikl',exact:true}).click();
  await expect(dlg).toContainText('Nema dostupnih aktivnosti');
  await dlg.getByRole('button',{name:'Trčanje',exact:true}).click();
  await expect(dlg.locator('details')).toHaveCount(4);
  expect(await dlg.evaluate(e=>e.scrollWidth-e.clientWidth)).toBeLessThan(3);
  await page.keyboard.press('Escape');
  await page.locator('#v1-prefs').click();
  await page.getByText('Prema danu',{exact:true}).click();
  await page.locator('[data-settings=metrics]').click();
  await page.locator('[data-toggle-metric=rhr]').click();
  await page.locator('[data-toggle-metric=loss]').click();
  await page.locator('[data-extra=loss]').selectOption({label:'Pokrivenost'});
  await page.locator('#v1-preferences').getByRole('button',{name:'Spremi',exact:true}).click();
  await page.reload();
  await expect(page.locator('[data-health=loss]')).toContainText('2/2');
  await page.locator('[data-health=loss]').click();await expect(dlg).toBeVisible();
  await page.keyboard.press('Escape');
  await page.setViewportSize({width:width<1000?1440:390,height:900});
  await expect(page.locator('[data-health=rhr]')).toBeVisible();
  await expect(page.locator('[data-health=loss]')).toHaveCount(0);
});
test('V1.3 · draft retained on close, visible conflict requires explicit version decision',async({page})=>{
  await page.clock.setFixedTime(new Date(date+'T18:00:00+01:00'));await mockDashboardApi(page,{expandedOverview:true});
  let version=1,writes=0;
  await page.route('**/api/journal**',r=>{
    const entry={date,notes:'Zapis '+version,fatigue:0,mood:null,updatedAt:date+'T09:00:0'+version+'Z'};
    if(r.request().method()==='POST'){
      writes++;
      if(writes===1){version++;return r.fulfill({status:409,json:{error:'Sukob'}})}
      expect(r.request().postDataJSON().expectedUpdatedAt).toBe(entry.updatedAt);
      Object.assign(entry,r.request().postDataJSON());
    }
    return r.fulfill({json:{ok:true,date,entry,history:[entry],events:[],eventHistory:[]}});
  });
  await page.goto('/');await page.locator('#v1-write').click();
  const note=page.locator('#v1-note');await note.fill('Ž'.repeat(500));
  await page.getByText('Sačuvaj skicu',{exact:true}).click();await page.keyboard.press('Escape');
  await page.locator('#v1-write').click();await expect(note).toHaveValue('Ž'.repeat(500));
  await page.locator('#v1-save-entry').click();await expect(page.locator('#v1-entry')).toContainText('Zapis 2');
  await page.getByText('Zadrži moje za provjeru').click();expect(writes).toBe(1);
  await page.locator('#v1-save-entry').click();await expect(note).toBeHidden();expect(writes).toBe(2);
});

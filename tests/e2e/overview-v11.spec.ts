import {test,expect} from '@playwright/test';
import {mockDashboardApi,dashboardPayload} from './fixtures';
import {sweatLoss} from '../../frontend/src/overview/sweat';
import type {DashboardPayload} from '../../frontend/src/lib/api';

const day='2026-12-11';
const entries=[{name:'Trčanje',ml:884,time:'08:15',sauna:false},
  {name:'Bicikl',ml:332,time:'12:00',sauna:false},{name:'Sauna',ml:null,time:'16:00',sauna:true}];
const sample={date:day,ml:1216,covered:2,entries};
test.use({serviceWorkers:'block',reducedMotion:'reduce',hasTouch:true});

test('V1.1 • retain measured zero, reject the wrong date, missing estimates and failed sources',()=>{
  const payload=dashboardPayload(day);
  function read(ml:number|null,date=day){
    Object.assign(payload.normalized,{overviewSweat:{date,ml,covered:ml===null?0:1,entries:entries.slice(0,1)}});
    return sweatLoss(payload as unknown as DashboardPayload);
  }
  expect(read(0).label).toBe('0 ml');
  expect(read(123,'2026-12-10').ml).toBeNull();
  expect(read(null).ml).toBeNull();
  expect(read(2301).scale).toBe(3000);
  Object.assign(payload.sources.activities,{ok:false});
  expect(read(123).ml).toBeNull();
});

test('V1.1 • touch, keyboard, 200% text and a date change keep sweat and goals distinct',async({page,browserName})=>{
  await page.clock.setFixedTime(new Date(day+'T18:00:00+01:00'));
  await mockDashboardApi(page);
  await page.route('**/api/dashboard?**',async r=>{
    const d=new URL(r.request().url()).searchParams.get('date')!;
    const p=dashboardPayload(d);
    Object.assign(p.normalized,{overviewSweat:d===day?sample:{date:d,covered:0,ml:null,entries:[]}});
    return r.fulfill({json:p});
  });
  await page.setViewportSize({width:390,height:844});
  await page.goto('/');
  const goals=page.locator('#day-movement'),loss=goals.locator('[data-goal="1"]');
  await expect(loss).toContainText('1.216 ml');
  await expect(loss).toContainText('2/3');
  const ring=goals.getByRole('button',{name:/Prsten · Gubitak znojem/});
  await expect(ring).toHaveAccessibleName(/najmanje 1.216 ml.*2 od 3/);
  await ring.press('Enter');
  const close=goals.getByRole('button',{name:'Zatvori cilj'});
  await expect(close).toBeFocused();
  const sources=goals.getByRole('link',{name:/Provjeri izvore/});
  if(browserName==='webkit'){
    // WebKit's default keyboard settings skip links during tab navigation.
    await sources.focus();
    await expect(sources).toBeFocused();
  }else{
    await page.keyboard.press('Tab');
    await expect(sources).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(close).toBeFocused();
  }
  await page.keyboard.press('Escape');
  await expect(ring).toBeFocused();
  await expect(goals).not.toContainText('Voda');
  await expect(goals.locator('svg[viewBox="0 0 160 160"] circle[stroke="#70cffb"]')).toHaveCount(1);
  await loss.tap();
  const dialog=page.getByRole('dialog',{name:'Gubitak znojem'});
  await expect(dialog).toContainText('Estimated Sweat Loss');
  await expect(dialog).toContainText('Sauna');
  await expect(dialog).toContainText('884 ml');
  await page.keyboard.press('Escape');
  await loss.focus();
  await page.keyboard.press('Enter');
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(loss).toBeFocused();
  await page.addStyleTag({content:'html{font-size:200%!important}'});
  for(const width of [320,390,999,1000,1440]){
    await page.setViewportSize({width,height:844});
    const bounds=await goals.locator('.rings text').first().evaluate(el=>el.getBoundingClientRect().toJSON());
    expect(bounds.height).toBeGreaterThanOrEqual(15);
    expect(bounds.width).toBeLessThan((await goals.locator('.rings').boundingBox())!.width*0.52);
    await expect.poll(()=>goals.evaluate(e=>e.scrollWidth-e.clientWidth)).toBeLessThan(2);
  }
  await page.getByRole('button',{name:'Prethodni dan',exact:true}).first().click();
  await expect(loss).toContainText('Bez aktivnosti');
  await expect(loss).not.toContainText('1.216 ml');
});

test('V1.1 • freshness and coverage vary independently, including cached detail',()=>{
  const p=dashboardPayload(day);
  function read(changes={},flags={}){
    Object.assign(p.normalized,{overviewSweat:{...sample,entries:entries.slice(0,2),...changes}});
    Object.assign(p.sources.activities,{ok:true,partial:true,freshness:'stale',fetchedAt:'2026-12-11T08:13:00Z',...flags});
    return sweatLoss(p as unknown as DashboardPayload);
  }
  expect(read()).toMatchObject({label:'1.216 ml',partial:false,stale:true});
  expect(read().status).toMatch(/Stariji zapis.*09:13/);
  expect(read({}, {fetchedAt:'invalid'}).status).toBe('Stariji zapis');
  expect(read({incomplete:true})).toMatchObject({partial:true,stale:true,label:'≥ 1.216 ml'});
  expect(read({entries}).status).toMatch(/Stariji zapis.*Dio procjena/);
  expect(read({incomplete:true},{freshness:'fresh'}).status).toBe('Nepotpun popis');
  expect(read({}, {partial:false,pending:true,freshness:'fresh'}).label).toBe('1.216 ml');
  Object.assign(p.sources,{activityDetail:{ok:true,freshness:'stale'}});
  expect(read({usedDetail:true},{partial:false,pending:false,freshness:'fresh'}).stale).toBe(true);
  expect(read({usedDetail:false},{partial:false,freshness:'fresh'}).stale).toBe(false);
});

test('V1.1 • center opens the estimate and refresh replaces the stale total after edits and deletion',async({page})=>{
  await page.clock.setFixedTime(new Date(day+'T18:00:00+01:00'));
  await mockDashboardApi(page);
  let rows=entries.slice(0,2),stale=true;
  await page.route('**/api/dashboard?**',r=>{
    const p=dashboardPayload(day);
    Object.assign(p.sources.activities,{freshness:stale?'stale':'fresh',partial:stale,fetchedAt:day+'T15:15:00Z'});
    Object.assign(p.normalized,{overviewSweat:{date:day,incomplete:false,entries:rows,covered:rows.length,
      ml:rows.length?rows.reduce((n,e)=>n+(e.ml??0),0):null}});
    return r.fulfill({json:p});
  });
  await page.setViewportSize({width:390,height:844});
  await page.goto('/');
  const goals=page.locator('#day-movement'),loss=goals.locator('[data-goal="1"]');
  await expect(loss).toHaveAccessibleName(/1.216 ml.*Stariji zapis.*16:15.*2 od 2/);
  await expect(loss).not.toContainText('≥');
  const measurements=page.locator('.v1 .ov-measure');
  await measurements.getByRole('button',{name:'Kretanje'}).click();
  await expect(measurements).toContainText('1.216 ml · Stariji zapis');
  await goals.locator('.rings').tap();
  const dlg=page.getByRole('dialog',{name:'Gubitak znojem'});
  await expect(dlg.getByRole('status')).toContainText('Stariji zapis');
  await expect(dlg).not.toContainText('poznati dio');
  await page.keyboard.press('Escape');
  stale=false;
  rows=[{...entries[0],ml:500},entries[1]];
  await page.locator('#refresh').click();
  await expect(loss).toContainText('832 ml');
  await expect(loss).not.toContainText('Stariji zapis');
  rows=[];
  await page.locator('#refresh').click();
  await expect(loss).toContainText('Bez aktivnosti');
  await expect(goals.locator('.rings text').first()).toHaveText('—');
});

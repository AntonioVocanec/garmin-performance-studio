import { expect, test } from '@playwright/test';
import { mockDashboardApi } from './fixtures';

// Keep WebKit fetches inside Playwright routing, including after SW activation.
test.use({serviceWorkers:'block',reducedMotion:'reduce'});

function response(score:number) {
  const date = (n:number) => new Date(Date.UTC(2026,1,1+n)).toISOString().slice(0,10);
  const days = Array.from({length:90}, (_,i)=>({
    date:date(i),
    readings:[{time:'06:00',moment:'Buđenje',score,recovery:120,load:480, sleep:85}],
    work:{plans:[],activities:[],planCoverage:'complete',activityCoverage:'complete'},
    study:{runs:[],sleepSeconds:25800,hrv:70,sleepMismatch:false,
      food:{date:date(i-1),complete:false,entries:0,estimated:false,carbs:null,kcal:null,protein:null,fat:null}}
  }));
  return {
    ok:true,refreshing:false,retryAfter:0,stale:false,message:null,
    snapshot:{syncedAt:'2026-05-01T10:'+score+':00+02:00',days,runna:{upcoming:[],fetchedAt:null}}
  };
}

for (const width of [320,390,768,1366,1920]) {
  test('Training Readiness navigation and refresh at '+width, async ({page})=>{
    const errors:string[] = [];
    page.on('pageerror', e=>errors.push(e.message));
    await page.setViewportSize({width,height:840});
    await mockDashboardApi(page);
    let result:unknown = response(53);
    const calls:string[] = [];
    await page.route('**/api/analytics/training-readiness**',route=>{
      calls.push(route.request().url());
      return result ? route.fulfill({json:result}) : route.abort();
    });
    await page.goto(width===390 ? '/#training-readiness' : '/');
    if (width!==390) {
      await page.getByRole('tab',{name:'Trening & Load'}).click();
      expect(calls).toHaveLength(0);
      await page.locator('.quick-nav-links a[href="#training-readiness"]').click();
    }
    const root = page.locator('#training-readiness-root');
    const nav = root.locator('.pr-nav button');
    const score = root.locator('.tr-summary svg .value');
    const refresh = root.locator('.readiness-sync button');
    await expect(nav.first()).toHaveText('Garmin i Runna', {timeout:15000});
    await expect(nav.first()).toHaveAttribute('aria-pressed','true');
    await expect(page.getByText('Pripremamo tvoj dan',{exact:true})).toBeHidden();
    await expect(root.locator('.ri')).toBeVisible();
    await expect(score).toHaveText('53');
    await expect(root.locator('.tr-factors details')).toHaveCount(6);
    await nav.nth(1).click();
    await expect(root.locator('.pr-day')).toBeVisible();
    await expect(root.locator('.pr-day')).toContainText('bez unosa');
    await nav.nth(2).click();
    const dates = root.locator('.tr-calendar button');
    await expect(dates).toHaveCount(90);
    // Center the day in the dashboard's scroll container above its fixed navigation.
    await dates.nth(87).evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
    await expect(dates.nth(87)).toBeInViewport();
    await dates.nth(87).click();
    await expect(root.locator('.pr-day')).toBeVisible();
    await expect(root.locator('time')).toHaveAttribute('datetime','2026-04-29');
    result=response(54);
    await refresh.click();
    await expect(score).toHaveText('54');
    expect(calls.at(-1)).toContain('force=true');
    await expect(nav.nth(1)).toHaveAttribute('aria-pressed','true');
    await expect(root.locator('time')).toHaveAttribute('datetime','2026-04-29');
    await nav.first().click();
    await expect(score).toBeVisible();
    result=null;
    await refresh.click();
    await expect(root.locator('.warning')).toContainText('zadnje učitane');
    await expect(score).toHaveText('54');
    expect(await root.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
    expect(errors).toEqual([]);
  });
}

test('Spremnost keeps local readings separate from morning research, plans and the dashboard date', async ({page})=>{
  const errors:string[] = [];
  page.on('pageerror', e=>errors.push(e.message));
  await mockDashboardApi(page);
  const result=response(53);
  const {days,runna}=result.snapshot;
  const reading=(time:string,score:number,moment='Buđenje')=>({...days[0].readings[0],time,score,moment});
  days[87].readings=[reading('06:00',81),reading('16:00',34)];
  days[88].readings=[reading('07:00',77),reading('17:00',49,'Ažuriranje')];
  days[89].readings=[];
  const unpaired={title:'Lagano trčanje',match:'none',activity:null,km:7,changed:false,reconstructed:false,instructions:''};
  const snapshot={...result.snapshot,days:days.map((d,i)=>i!==89?d:{...d,work:{...d.work,plans:[unpaired]}}),
    runna:{...runna,upcoming:[{...unpaired,date:'2026-05-02',title:'Dužina',match:'upcoming',coverage:'complete'}]}};
  await page.route('**/api/analytics/training-readiness**',route=>route.fulfill({json:{...result,snapshot}}));
  await page.goto('/#training-readiness');
  const root=page.locator('#training-readiness-root');
  const globalDate=page.locator('#date');
  const selected=root.locator('time');
  const score=root.locator('.tr-summary svg .value');
  const views=root.locator('.pr-nav button');
  const calendar=views.nth(2);
  const research=views.nth(1);
  const main=views.first();
  const stamp=root.locator('.tr-stamp');
  await expect(stamp).toContainText('17:00');
  const original=await globalDate.inputValue();
  expect(original).toBeTruthy();
  await expect(selected).toHaveAttribute('datetime','2026-04-30');
  await expect(root.locator('.tr-coverage')).toContainText('1. 5. 2026.');
  await research.click();
  const morning=root.locator('.pr-day article').last();
  await expect(morning).toContainText('07:00');
  await expect(morning.locator('strong')).toContainText('77');
  await main.click();
  await expect(score).toHaveText('49');
  await root.getByRole('button',{name:'Sljedeći dan'}).click();
  await expect(score).toHaveText('—');
  await expect(stamp).toContainText('Bez očitanja');
  await expect(root.locator('.ri-unpaired')).toContainText('Lagano trčanje');
  await expect(root.locator('.ri-unpaired')).toContainText('Izvedba još nije zabilježena');
  await expect(root.locator('.ri-timeline')).toHaveCount(0);
  await expect(root.locator('.ri-future details summary')).toContainText('Dužina');
  await expect(root.locator('.ri-future details summary')).toContainText('Spremnost nedostupna');
  await root.locator('.tr-toolbar .tr-latest').click();
  await expect(stamp).toContainText('17:00');
  await root.locator('.tr-score .tr-times button').first().press('Enter');
  await expect(stamp).toContainText('07:00');
  await calendar.click();
  await expect(root.locator('.tr-day-detail')).toContainText('07:00');
  const daysInCalendar=root.locator('.tr-calendar button');
  await expect(daysInCalendar.last()).toHaveAccessibleName(/Bez očitanja/);
  await expect(daysInCalendar.nth(87)).toHaveAccessibleName(/Više buđenja/);
  await root.getByRole('button',{name:'Zadnje buđenje'}).press('Space');
  await expect(daysInCalendar.nth(87).locator('b')).toHaveText('34');
  await root.getByRole('button',{name:'Prvo buđenje'}).click();
  await expect(daysInCalendar.nth(87).locator('b')).toHaveText('81');
  await root.getByRole('button',{name:'Zadnje buđenje'}).click();
  await daysInCalendar.nth(87).press('Enter');
  await expect(stamp).toContainText('16:00');
  await expect(score).toHaveText('34');
  await research.click();
  await expect(morning).toContainText('06:00');
  await expect(morning.locator('strong')).toContainText('81');
  await main.click();
  await expect(stamp).toContainText('16:00');
  await calendar.click();
  await root.locator('.tr-caption .tr-latest').press('Enter');
  await expect(main).toHaveAttribute('aria-pressed','true');
  await expect(stamp).toContainText('17:00');
  await expect(globalDate).toHaveValue(original);
  await page.getByRole('tab',{name:'Pregled',exact:true}).click();
  await expect(globalDate).toHaveValue(original);
  await page.getByRole('tab',{name:'Trening & Load'}).click();
  await page.locator('.quick-nav-links a[href="#training-readiness"]').click();
  await expect(stamp).toContainText('17:00');
  await expect(globalDate).toHaveValue(original);
  const changed=original==='2026-10-28'?'2026-10-29':'2026-10-28';
  const refreshed=page.waitForResponse(r=>r.url().includes('/api/dashboard') && r.url().includes(changed));
  await globalDate.fill(changed);
  await globalDate.press('Tab');
  await refreshed;
  await expect(globalDate).toHaveValue(changed);
  await expect(stamp.locator('strong')).toHaveText('17:00');
  await expect(selected).toHaveAttribute('datetime','2026-04-30');
  expect(errors).toEqual([]);
});

test('Spremnost reloads a direct link and polls the visible panel without forcing Garmin',async({page})=>{
  await page.clock.install();
  await mockDashboardApi(page);
  let score=53;
  const calls:string[]=[];
  await page.route('**/api/analytics/training-readiness**',route=>{
    calls.push(route.request().url());
    return route.fulfill({json:response(score)});
  });
  await page.goto('/#training-readiness');
  const panel=page.locator('#training-readiness #training-readiness-panel');
  const value=panel.locator('#training-readiness-root .tr-summary svg .value');
  await expect(value).toHaveText('53');
  await page.reload();
  await expect(panel).toHaveAttribute('open','');
  await expect(value).toHaveText('53');
  score=55;
  await page.clock.fastForward(62000);
  await expect(value).toHaveText('55');
  expect(calls.at(-1)).not.toContain('force=true');
});

test('Spremnost distinguishes empty, incomplete and unavailable readings',async({page})=>{
  await mockDashboardApi(page);
  const data=response(53);
  let snapshot:unknown=null;
  await page.route('**/api/analytics/training-readiness**', route=>route.fulfill({json:{...data,snapshot}}));
  await page.goto('/#training-readiness');
  const root=page.locator('#training-readiness-root');
  const status=root.locator('.readiness-sync');
  await expect(status).toContainText('trenutno nisu dostupni');
  snapshot={...data.snapshot,days:data.snapshot.days.slice(0,3)};
  await status.locator('button').click();
  await expect(status).toContainText('Dio podataka o spremnosti nije dostupan');
  await expect(root.locator('.tr-summary')).toHaveCount(0);
  snapshot={...data.snapshot,days:data.snapshot.days.map(d=>({...d,readings:[]}))};
  await status.locator('button').click();
  await expect(root.locator('.tr-empty')).toContainText('nema očitanja');
  await expect(root.locator('.tr-latest').first()).toBeDisabled();
  await expect(root.locator('.tr-summary svg .value')).toHaveText('—');
  await root.locator('.pr-nav button').nth(1).click();
  await expect(root.locator('.pr-days')).toContainText('0 / 90');
  await expect(root.locator('.pr-result')).not.toContainText(/NaN|Infinity/);
});

test('lost verified local scope removes the previously displayed legacy readiness snapshot',async({page})=>{
  await mockDashboardApi(page);
  let visible=true;
  await page.route('**/api/analytics/training-readiness**',route=>route.fulfill({json:visible?{
    ...response(53),snapshotSource:'legacy-local',scopeAvailable:true,_noSourceRead:true
  }:{ok:true,snapshot:null,snapshotSource:null,scopeAvailable:false,localMeasurements:null,
     _noSourceRead:true,refreshing:false,stale:true,retryAfter:0,message:'Lokalni profil nije potvrden.'}}));
  await page.goto('/#training-readiness');
  const root=page.locator('#training-readiness-root');
  await expect(root.locator('.tr-summary svg .value')).toHaveText('53');
  await expect(root.getByText('Stariji lokalni zapis; profil nije potvrđen.',{exact:false})).toHaveCount(0);
  visible=false;
  await root.locator('.readiness-sync button').click();
  await expect(root.locator('.tr-summary svg .value')).toHaveCount(0);
  await expect(root.getByText('Stariji lokalni zapis; profil nije potvrđen.')).toHaveCount(0);
  await expect(root.getByText('Podaci o spremnosti trenutno nisu dostupni.')).toBeVisible();
});

for (const width of [320,390,1366]) test('compact readiness controls retain real readings at '+width,async({page})=>{
  await page.setViewportSize({width,height:840});
  await mockDashboardApi(page);
  const data=response(53);
  await page.route('**/api/analytics/training-readiness**',route=>route.fulfill({json:{
    ...data,localMeasurements:{data:[{date:'2026-04-30',producer:'mcp',readings:[
      {timestampLocal:'2026-04-30T06:31:00',context:'AFTER_WAKEUP_RESET',score:59}
    ]}]}
  }}));
  await page.goto('/#training-readiness');
  const root=page.locator('#training-readiness-root');
  const details=root.locator('.readiness-measurements');
  const summary=details.locator('summary');
  const refresh=root.locator('.readiness-sync button');
  await expect(summary).toBeVisible();
  await expect(refresh).toBeVisible();
  await expect(details).not.toHaveAttribute('open','');
  const a=await summary.boundingBox(),b=await refresh.boundingBox(),c=await root.locator('.readiness-sync').boundingBox();
  expect(a&&b&&c).toBeTruthy();
  expect(Math.abs(a!.y-b!.y)).toBeLessThanOrEqual(4);
  expect(c!.height).toBeLessThanOrEqual(66);
  expect(a!.x+a!.width).toBeLessThanOrEqual(b!.x+1);
  await summary.click();
  await expect(details.getByText(/06:31 Buđenje: 59/)).toBeVisible();
  await expect(refresh).toBeEnabled();
  expect(await root.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
  await summary.click();
  await expect(details).not.toHaveAttribute('open','');
});

test('new Garmin scores open first and the earlier full report remains separate', async ({page})=>{
  await page.setViewportSize({width:390,height:844});
  await mockDashboardApi(page);
  let score=76;
  let received=false;
  await page.route('**/api/analytics/training-readiness**',r=>r.fulfill({json:{
    ...response(44),_noSourceRead:true,scopeAvailable:true,snapshotSource:'legacy-local',
    localMeasurements:{through:'2026-05-04',latestFetchedAt:'2026-05-04T06:42:00Z',data:[
      {date:'2026-05-02',readings:[{timestampLocal:'2026-05-02T07:05:00',context:'AFTER_WAKEUP_RESET',score:40}]},
      {date:'2026-05-04',readings:received?[
        {timestampLocal:'2026-05-04T07:05:00',context:'AFTER_WAKEUP_RESET',score:72},
        {timestampLocal:'2026-05-04T08:40:00',context:'UPDATE_REALTIME_VARIABLES',score}]:[]}
    ]}
  }}));
  await page.goto('/#training-readiness');
  const panel=page.locator('#training-readiness-root');
  const scoreOfDay=panel.locator('.tr-score');
  await expect(panel.locator('.tr-date time')).toHaveAttribute('datetime','2026-05-02');
  received=true;
  await panel.getByRole('button',{name:'Osvježi spremnost'}).click();
  await expect(panel.locator('.tr-date time')).toHaveAttribute('datetime','2026-05-04');
  await expect(panel.locator('.tr-source')).toContainText('08:42');
  await expect(scoreOfDay.locator('.tr-stamp')).toContainText('08:40');
  await expect(scoreOfDay.locator('.value')).toHaveText('76');
  await expect(panel.locator('.tr-factors')).toHaveCount(0);
  await panel.getByRole('button',{name:'Prethodni dan',exact:true}).click();
  await expect(panel.locator('.tr-date time')).toHaveAttribute('datetime','2026-05-03');
  await expect(scoreOfDay).toContainText('nema očitanja');
  await panel.getByRole('button',{name:'Osvježi spremnost'}).click();
  await expect(panel.locator('.tr-date time')).toHaveAttribute('datetime','2026-05-03');
  await panel.getByRole('button',{name:'Detaljna arhiva'}).click();
  await expect(panel.locator('.tr-source')).toContainText('Runna');
  await expect(scoreOfDay.locator('.value')).toHaveText('44');
  await panel.getByRole('button',{name:'Očitanja',exact:true}).click();
  score=81;
  await panel.getByRole('button',{name:'Osvježi spremnost'}).click();
  await expect(scoreOfDay.locator('.value')).toHaveText('81');
});

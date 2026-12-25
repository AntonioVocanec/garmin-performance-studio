import { test, expect, type Page } from '@playwright/test';
import { mockDashboardApi } from './fixtures';

// Keep the mocked profile routes in Playwright on engines that also register the PWA.
// Stabilize pointer clicks while the dashboard scrolls between distant sections.
test.use({timezoneId:'America/New_York', serviceWorkers:'block', reducedMotion:'reduce'});

async function checkTrends(page:Page){
  const form=page.locator('#garmin-performance-profile');
  await expect(form.locator('.race-predictions-panel')).toBeVisible();
  await expect(form.locator('.personal-records-panel')).toBeVisible();
  await expect(form).not.toContainText(/running economy/i);
  await expect(page.locator('[aria-label="Running Economy"]:is(section,article)')).toHaveCount(1);
  await expect(page.locator('#running-economy #running-economy-panel #running-economy-root')).toHaveCount(1);
  await expect(page.locator('.running-economy-panel,.running-economy-summary,#running-economy-chart,#running-economy-score,#running-economy-change,#running-economy-coverage')).toHaveCount(0);
  expect(await form.evaluate(el=>{
    const race=el.querySelector('.race-predictions-panel')!.getBoundingClientRect();
    const records=el.querySelector('.personal-records-panel')!.getBoundingClientRect();
    return el.scrollWidth<=el.clientWidth+1 && Math.abs(race.width-records.width)<=1 && records.top>=race.bottom;
  })).toBe(true);
}

for (const width of [320,390,768,1366,1920]) {
  test('single standalone tool follows date, refresh and direct navigation at '+width,async ({page})=>{
    await page.setViewportSize({width,height:900});
    await page.clock.setFixedTime(new Date('2026-12-16T12:00:00Z'));
    await mockDashboardApi(page);
    await page.route('**/api/garmin-profile**',route=>{
      const query=new URL(route.request().url()).searchParams;
      const date=query.get('date');
      const history=[
        {date:'2026-12-01',score:209.75,classification:'TRAINED'},
        {date:'2026-12-11',score:query.get('force')==='1'?206.25:207.5,classification:'TRAINED'},
        {date:'2026-12-16',score:205,classification:'TRAINED'},
      ];
      return route.fulfill({json:{ok:true,data:{date,runningEconomy:{history}}}});
    });
    const root=page.locator('#running-economy-root');
    await page.goto('/#running-economy');
    await expect(root.locator('.measure strong')).toHaveText('205');
    await page.reload();
    await expect(root.locator('.measure strong')).toHaveText('205');
    await expect(root.getByRole('button',{name:'7 d',exact:true})).toHaveAttribute('aria-pressed','true');
    await expect(root.locator('.plot i')).toHaveCount(2);
    await root.getByRole('button',{name:'28 d',exact:true}).click();
    await expect(root.locator('.plot i')).toHaveCount(3);
    await page.locator('.quick-nav-links a[href="#training-trends"]').click();
    await checkTrends(page);
    await page.locator('#date').fill('2026-12-15');
    await page.locator('#date').blur();
    await expect(root.locator('.measure strong')).toHaveText('207,5');
    await checkTrends(page);
    await page.locator('.quick-nav-links a[href="#running-economy"]').click();
    await expect(root.locator('time')).toHaveAttribute('datetime','2026-12-11');
    await expect(root.locator('.missing')).toContainText('15. 12. 2026.');
    await expect(root.locator('.plot i')).toHaveCount(2);
    await root.locator('.plot').press('Home');
    const refreshed=page.waitForResponse(r=>r.url().includes('/api/garmin-profile') && new URL(r.url()).searchParams.get('force')==='1');
    await page.locator('#refresh').click();
    await refreshed;
    await expect(root.locator('.measure strong')).toHaveText('209,75');
    await expect(root.getByRole('button',{name:'28 d',exact:true})).toHaveAttribute('aria-pressed','true');
    await root.locator('.last').click();
    await expect(root.locator('.measure strong')).toHaveText('206,25');
    expect(await root.evaluate(e=>e.scrollWidth-e.clientWidth)).toBeLessThanOrEqual(1);
    await expect(page.locator('#date')).toHaveValue('2026-12-15');
  });
}

test('Trendovi and Pregled preserve the local range and selection without writing #date',async ({page})=>{
  await page.clock.setFixedTime(new Date('2026-12-16T12:00:00Z'));
  await mockDashboardApi(page);
  const scores=new Map([[120,210],[40,205],[0,202]]);
  const history=Array.from({length:365},(_,age)=>({
    date:new Date(Date.parse('2026-12-16')-age*86400000).toISOString().slice(0,10),
    score:scores.get(age)??null,
  }));
  await page.route('**/api/garmin-profile**',route=>{
    const date=new URL(route.request().url()).searchParams.get('date');
    return route.fulfill({json:{ok:true,data:{date,runningEconomy:{...history[0],classification:'WELL_TRAINED',history}}}});
  });
  await page.goto('/#running-economy');
  const root=page.locator('#running-economy-root');
  const score=root.locator('.measure strong');
  const delta=root.locator('.stats strong').first();
  const trend=page.locator('.quick-nav-links a[href="#training-trends"]');
  await expect(score).toHaveText('202');
  await root.getByRole('button',{name:'365 d'}).click();
  await expect(delta).toContainText('−8');
  await expect(root.locator('.plot i')).toHaveCount(3);
  await root.getByRole('button',{name:'90 d'}).click();
  await root.locator('.plot').press('Home');
  await expect(score).toHaveText('205');
  await trend.click();
  await checkTrends(page);
  await page.locator('.quick-nav-links a[href="#running-economy"]').click();
  await expect(score).toHaveText('205');
  await page.getByRole('tab',{name:'Pregled'}).click();
  await page.getByRole('tab',{name:'Trening & Load'}).click();
  await page.locator('.quick-nav-links a[href="#running-economy"]').click();
  await expect(root.getByRole('button',{name:'90 d'})).toHaveAttribute('aria-pressed','true');
  await expect(score).toHaveText('205');
  await root.getByRole('button',{name:'365 d'}).click();
  await root.locator('.plot').press('Home');
  await expect(page).toHaveURL(/#running-economy$/);
  await expect(score).toHaveText('210');
  await expect(page.locator('#date')).toHaveValue('2026-12-16');
  await root.getByRole('button',{name:'28 d'}).click();
  await expect(delta).toHaveText('—');
  await page.locator('#date').fill('2026-12-15');
  await page.locator('#date').blur();
  await expect(root).toContainText('Nema zapisa u odabranom razdoblju');
  await root.getByRole('button',{name:'Prikaži 365 dana',exact:true}).click();
  await expect(score).toHaveText('205');
  await expect(root.locator('time')).toHaveAttribute('datetime','2026-11-06');
  await expect(root.locator('.plot i')).toHaveCount(2);
});

test('daily history keeps calendar gaps and jumps to changes on a narrow screen', async ({page})=>{
  await page.setViewportSize({width:375,height:812});
  await page.clock.setFixedTime(new Date('2026-10-31T12:00:00Z'));
  await mockDashboardApi(page);
  const history = [
    {date:'2026-05-01',score:216}, {date:'2026-10-26',score:212},
    {date:'2026-10-27',score:212}, {date:'2026-10-30',score:207}, {date:'2026-10-31',score:207}
  ];
  await page.route('**/api/garmin-profile**',route=>route.fulfill({json:{ok:true,
    data:{date:'2026-10-31',runningEconomy:{...history.at(-1),classification:'TRAINED',history}}
  }}));
  await page.goto('/#running-economy');
  const root=page.locator('#running-economy-root');
  await expect(root.getByRole('button',{name:'7 d',exact:true})).toHaveAttribute('aria-pressed','true');
  await root.getByRole('button',{name:'365 d'}).click();
  await expect(root.getByRole('button',{name:'365 d'})).toHaveAttribute('aria-pressed','true');
  await expect(root.locator('.plot i')).toHaveCount(5);
  await expect(root.locator('.plot polyline.measured-line')).toHaveCount(2);
  await expect(root.locator('.plot polyline.visual-gap-line')).toHaveCount(2);
  await expect(root.locator('.plot .carry-line')).toHaveCount(0);
  const changes=root.locator('.milestones button');
  await expect(changes).toHaveCount(3);
  await changes.nth(1).click();
  await expect(root.locator('.measure strong')).toHaveText('212');
  await root.getByRole('button',{name:'28 d'}).click();
  await expect(root.locator('.measure strong')).toHaveText('207');
  await expect(changes).toHaveCount(2);
  await expect(root.locator('.plot i')).toHaveCount(4);
  await expect(root.locator('.stats strong').first()).toContainText('2,36');
  expect(await root.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
});

for (const width of [390,1366]) test('Running Economy opens in Trening & Load and uses the existing profile at '+width, async ({page})=>{
  await page.setViewportSize({width,height:844});
  await page.clock.setFixedTime(new Date('2026-12-16T12:00:00Z'));
  const mobile=width<=1040;
  const navigation=page.locator(mobile?'#ps-tools':'#ps-rail');
  const openTools=async ()=>{
    if(mobile){
      const more=page.locator('#ps-more');
      await expect(more).toHaveText('Više');
      await more.click();
    }
    await expect(navigation).toBeVisible();
  };
  const errors: string[] = [];
  page.on('pageerror', e=>errors.push(e.message));
  let requests=0;
  page.on('request', req=>{if(req.url().includes('/api/garmin-profile')) requests++});
  await mockDashboardApi(page);
  await page.goto('/#running-economy');
  const root=page.locator('#running-economy-root');
  await expect(page).toHaveURL(/#running-economy$/);
  await expect(page.locator('#running-economy-panel')).toHaveAttribute('open','');
  await expect(page.locator('#dashboard-tab-performance')).toHaveAttribute('aria-selected','true');
  await expect(root.locator('.measure strong')).toHaveText('211');
  await expect(root.locator('.classification')).toHaveText('Utrenirano');
  await expect(root).toBeInViewport();
  const date=await page.locator('#date').inputValue();
  await openTools();
  const economy=navigation.locator('a[href="#running-economy"]');
  await expect(navigation.locator('a[href="#run-analysis"] + a[href="#training-status"] + a[href="#vo2-max"] + a[href="#endurance-score"] + a[href="#running-tolerance"] + a[href="#load-focus"] + a[href="#running-economy"]')).toHaveText('Running Economy');
  await expect(economy).toHaveAttribute('aria-current',mobile?'page':'location');
  for(const [id,name] of [['run-analysis','Analiza trčanja'],['vo2-max','VO₂ Max'],['running-economy','Running Economy']]){
    if(id!=='run-analysis') await openTools();
    const link=navigation.getByRole('link',{name,exact:true});
    await expect(link).toHaveAttribute('href','#'+id);
    await expect(link).toBeVisible();
    await expect(link).toBeEnabled();
    await link.click();
    await expect(page).toHaveURL(url=>url.hash==='#'+id);
    await expect(page.locator('#'+id+'-panel')).toHaveAttribute('open','');
  }
  await expect(root).toBeInViewport();
  await expect(root.locator('time')).toHaveAttribute('datetime',date);
  await root.getByRole('button',{name:'365 d'}).click();
  await root.getByRole('button',{name:'Žene'}).click();
  await root.getByRole('slider',{name:'Primjer ekonomičnosti'}).press('Home');
  await expect(root.locator('li[aria-current]')).toContainText('Elitno');
  await expect(root.locator('.measure strong')).toHaveText('211');
  await expect(root.locator('.classification')).toHaveText('Utrenirano');
  await openTools();
  await navigation.locator('a[href="#training-trends"]').click();
  await checkTrends(page);
  await openTools();
  await economy.click();
  await expect(page).toHaveURL(/#running-economy$/);
  await expect(root).toBeInViewport();
  await expect(page.locator('#date')).toHaveValue(date);
  expect(requests).toBe(1);
  expect(errors).toEqual([]);
});

test('one record, unavailable source and empty date never show a stale estimate', async ({page})=>{
  await mockDashboardApi(page);
  await page.route('**/api/garmin-profile**',async route=>{
    const date=new URL(route.request().url()).searchParams.get('date');
    const fail=date==='2025-08-03';
    const empty=date==='2025-08-02';
    const runningEconomy=fail||empty?null:{date,score:210,history:[{date,score:210}]};
    await route.fulfill({json:{ok:true,partial:fail,data:{date,runningEconomy,runningEconomyUnavailable:fail}}});
  });
  await page.goto('/#running-economy');
  const root=page.locator('#running-economy-root');
  await expect(root).toContainText('Za usporedbu treba još jedan zapis');
  await expect(root.locator('.classification')).toHaveCount(0);
  for (const [date, text] of [['2025-08-03','Dohvat procjena nije uspio'],['2025-08-02','Nema zapisa u odabranom razdoblju']]){
    await page.locator('#date').fill(date);
    // WebKit commits an edited date on blur.
    await page.locator('#date').blur();
    await expect(page.locator('#dashboard-view-performance')).toHaveAttribute('data-rendered-date',date);
    await expect(root).toContainText(text);
    await expect(root.locator('.measure')).toHaveCount(0);
  }
});

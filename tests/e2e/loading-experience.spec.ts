import {test, expect, type Page} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

const today = '2026-12-09';
const first = '2026-12-07';
const second = '2026-12-08';

function barrier() {
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  return {wait, release};
}

async function setup(page: Page) {
  await page.clock.setFixedTime(new Date(today+'T12:00:00Z'));
  await mockDashboardApi(page);
  await page.route('**/api/nutrition/profile', route =>
    route.fulfill({json:{ok:true,data:{version:1}}}));
  await page.route('**/api/nutrition/energy?**', route => {
    const date = new URL(route.request().url()).searchParams.get('date');
    return route.fulfill({json:{ok:true,data:{date,status:'available',totalCalories:2100,
      workoutStatus:'available',workouts:[{name:'Trening '+date,activeCalories:125}]}}});
  });
  const gates = new Map<string,Promise<void>>();
  const errors = new Set<string>();
  await page.route('**/api/nutrition/diary?**', async route => {
    const date = new URL(route.request().url()).searchParams.get('date')!;
    await gates.get(date);
    if (errors.has(date)) return route.fulfill({status:503,json:{ok:false,error:'Privremeno nedostupno'}});
    const nutrients = {kcal:'501',protein:'28',carbs:'70',fat:'13',fiber:'5'};
    return route.fulfill({json:{ok:true,data:{date,complete:false,entries:[],nutrients,
      comparableNutrients:nutrients,targets:{calories:2000,protein:100,carbs:250,fat:70}}}});
  });
  return {gates,errors};
}

async function expectReady(page: Page, date: string) {
  await expect(page.locator('#startup-status')).toHaveCount(0);
  await expect(page.locator('.nutrition')).toHaveAttribute('aria-busy','false');
  await expect(page.getByRole('region',{name:'Kalorije po aktivnosti'})).toContainText('Trening '+date);
}

for (const width of [390,1440]) {
  test('diary ready gate and date feedback at '+width+'px', async ({page},info) => {
    const runtimeErrors: string[] = [];
    page.on('pageerror', e => runtimeErrors.push(e.message));
    await page.setViewportSize({width,height:900});
    const {gates,errors} = await setup(page);
    const opening = barrier();
    gates.set(today,opening.wait);
    await page.goto('/#nutrition-overview');
    const splash = page.locator('#startup-status');
    await expect(splash.getByText('Pripremamo tvoj dan')).toBeVisible();
    await expect(splash.locator('time')).toHaveAttribute('datetime',today);
    await expect(splash.locator('time')).toContainText('prosinca');
    await expect(splash.locator('.startup-rings i')).toHaveCount(3);
    await expect(page.locator('main.shell')).toHaveAttribute('aria-busy','true');
    await page.screenshot({path:info.outputPath('startup.png')});
    opening.release();
    await expectReady(page,today);

    const dateInput = page.locator('#date');
    const panel = page.locator('.nutrition-nutrient-panels');
    const height = await panel.evaluate(el => el.getBoundingClientRect().height);
    const calendar = page.locator('.daily-calendar');
    const section = page.locator('.nutrition-day');
    const sectionTop = await section.evaluate(el => el.getBoundingClientRect().top + document.getElementById('app-content')!.scrollTop);
    const top = await calendar.evaluate(el => el.getBoundingClientRect().top + document.getElementById('app-content')!.scrollTop);
    const dateGate = barrier();
    gates.set(first,dateGate.wait);
    await page.evaluate(() => {
      const probe = {start:0, firstSkeleton:0, sawOld:false};
      Object.assign(window,{dayProbe:probe});
      document.addEventListener('change', event => {
        if ((event.target as Element).id === 'date') probe.start = performance.now();
      },{capture:true});
      new MutationObserver(() => {
        if (!probe.start) return;
        if (document.querySelector('.day-skeleton.visible') && !probe.firstSkeleton)
          probe.firstSkeleton = performance.now() - probe.start;
        if (document.querySelector('.nutrition[aria-busy=true] .workouts')?.textContent?.includes('Trening 2026-12-09'))
          probe.sawOld = true;
      }).observe(document.body,{subtree:true,attributes:true,childList:true});
    });
    try {
      await dateInput.fill(first);
      await expect(calendar).toBeVisible();
      await expect(page.getByRole('tab',{name:'Prehrana',exact:true})).toBeVisible();
      await expect(page.locator('.day-skeleton.visible').first()).toBeVisible();
      expect(await page.evaluate(() => (window as any).dayProbe.firstSkeleton)).toBeGreaterThanOrEqual(145);
      expect(Math.abs((await panel.evaluate(el => el.getBoundingClientRect().height))-height)).toBeLessThan(2);
      expect(Math.abs((await calendar.evaluate(el => el.getBoundingClientRect().top+document.getElementById('app-content')!.scrollTop))-top)).toBeLessThan(2);
      expect(Math.abs((await section.evaluate(el => el.getBoundingClientRect().top+document.getElementById('app-content')!.scrollTop))-sectionTop)).toBeLessThan(2);
      await page.screenshot({path:info.outputPath('transition.png')});
      await expect(page.locator('.day-skeleton p')).toContainText('Čekamo odgovor poslužitelja',{timeout:6000});
      expect(await page.evaluate(() => (window as any).dayProbe.sawOld)).toBe(false);
      // The earlier response can finish after the new date has already rendered.
      await dateInput.fill(second);
      await expectReady(page,second);
    } finally { dateGate.release(); }
    await expectReady(page,second);
    await dateInput.fill(first);
    await expectReady(page,first);

    const gets: string[] = [];
    page.on('request', r => {if(r.url().includes('/api/nutrition/')) gets.push(r.url())});
    await page.evaluate(() => { (window as any).dayProbe.firstSkeleton=0; });
    await dateInput.fill(second);
    await expectReady(page,second);
    expect(gets).toEqual([]);
    expect(await page.evaluate(() => (window as any).dayProbe.firstSkeleton)).toBe(0);

    const failedDay = '2026-12-05';
    errors.add(failedDay);
    await dateInput.fill(failedDay);
    const error = page.locator('.nutrition [role=alert]');
    await expect(error.getByRole('button',{name:'Pokušaj ponovno'})).toBeVisible();
    await expect(page.getByText('Trening '+second,{exact:true})).toHaveCount(0);
    errors.delete(failedDay);
    await error.getByRole('button').click();
    await expectReady(page,failedDay);
    const reloading = barrier();
    gates.set(today,reloading.wait);
    await page.reload();
    await expect(splash.locator('time')).toHaveAttribute('datetime',today);
    reloading.release();
    await expectReady(page,today);
    expect(runtimeErrors).toEqual([]);
  });
}

test('reduced motion, slow initial source and initial retry', async ({page}) => {
  await page.emulateMedia({reducedMotion:'reduce'});
  const {gates,errors} = await setup(page);
  const gate = barrier();
  gates.set(today,gate.wait);
  errors.add(today);
  await page.goto('/#nutrition-diary');
  const splash=page.locator('#startup-status');
  await expect(splash.locator('.startup-note')).toContainText('dnevnik',{timeout:6000});
  expect(await splash.locator('.startup-rings i').first().evaluate(el => getComputedStyle(el,'::after').animationName)).toBe('none');
  gate.release();
  await expect(splash.getByRole('button',{name:'Pokušaj ponovno'})).toBeVisible();
  await expect(splash.locator('.startup-rings')).toBeHidden();
  errors.clear();
  await splash.getByRole('button').click();
  await expectReady(page,today);
});

test('dashboard date change keeps the shell, masks stale cards and retries a failed day', async ({page}) => {
  await mockDashboardApi(page);
  await page.goto('/');
  await expect(page.locator('#startup-status')).toHaveCount(0);
  const paused = barrier();
  let fail = true;
  await page.route('**/api/dashboard?date='+first, async route => {
    await paused.wait;
    if (fail) return route.fulfill({status:503,json:{error:'Privremeno nedostupno'}});
    return route.fallback();
  });
  await page.locator('#date').fill(first);
  await expect(page.locator('main.shell')).toHaveAttribute('data-day-load','visible');
  await expect(page.locator('#day-summary [data-health=sleep]')).toBeHidden();
  await expect(page.locator('.topbar')).toBeVisible();
  await expect(page.getByRole('tab',{name:'Pregled',exact:true})).toBeVisible();
  await expect(page.locator('.dashboard-day-feedback [role=status]')).toBeVisible({timeout:6000});
  paused.release();
  const retry=page.locator('.dashboard-day-feedback button');
  await expect(retry).toBeVisible();
  fail=false;
  await retry.click();
  await expect(page.locator('#day-summary [data-health=sleep]')).toBeVisible();
  await expect(page.locator('#dashboard-view-overview')).toHaveAttribute('aria-busy','false');
});

test('startup ready within 150 ms skips the indicator and reveals the shell immediately', async ({page}) => {
  // Exercise the shipped HTML gate with a deterministic clock and the real ready event.
  await page.clock.install({time:new Date(today+'T12:00:00Z')});
  await page.clock.pauseAt(new Date(today+'T12:00:01Z'));
  await page.route('**/assets/*.js', route => route.fulfill({contentType:'application/javascript',body:''}));
  await page.goto('/#nutrition-overview');
  const content = page.locator('#startup-status .startup-content');
  await expect(content).toBeHidden();
  await page.clock.runFor(100);
  await expect(content).toBeHidden();
  await page.evaluate(() => window.dispatchEvent(new Event('nutrition:initial-ready')));
  await expect(page.locator('#startup-status')).toHaveCount(0);
  await expect(page.locator('.topbar')).toBeVisible();
  await page.clock.runFor(3100);
  await expect(content).toHaveCount(0);
});

test('a late check-in cannot expose or save the preceding date while the dashboard is ready', async ({page}) => {
  await mockDashboardApi(page);
  const hold = barrier();
  let delayed = false;
  await page.route('**/api/journal?**', async route => {
    const date = new URL(route.request().url()).searchParams.get('date')!;
    if (date === first && delayed) await hold.wait;
    return route.fulfill({json:{ok:true,date,entry:{notes:'Bilješka '+date},history:[],events:[]}});
  });
  await page.goto('/#daily-check-in');
  const input = page.locator('#date');
  const checkIn = page.locator('#daily-check-in');
  const entered = await input.inputValue();
  await expect(page.locator('#journal-notes')).toHaveValue('Bilješka '+entered);
  delayed = true;
  await input.fill(first);
  try {
    await expect(page.locator('#dashboard-view-overview')).toHaveAttribute('aria-busy','false');
    await expect(checkIn).toHaveAttribute('aria-busy','true');
    await expect(page.locator('#journal-notes')).toBeHidden();
  } finally { hold.release(); }
  await expect(page.locator('#journal-notes')).toHaveValue('Bilješka '+first);
  await expect(checkIn).toHaveAttribute('aria-busy','false');
});

test('cold overview paints the selected day before loading secondary analytics', async ({page}) => {
  await setup(page);
  const day = barrier();
  let decisionReads = 0;
  let analyticsBeforeDay = false;
  let dayReady = false;
  page.on('request', request => {
    const path = new URL(request.url()).pathname;
    if (path === '/api/analytics/training-decision') decisionReads++;
    if (/\/assets\/(TrainingDecision|RecoveryContributions)-[^/]+\.js$/.test(path) && !dayReady) {
      analyticsBeforeDay = true;
    }
  });
  await page.route('**/api/dashboard?**', async route => {
    await day.wait;
    dayReady = true;
    await route.fallback();
  });
  try {
    await page.goto('/#training-decision', {waitUntil:'commit'});
    await expect(page.locator('.navigation-dock')).toBeAttached();
    await expect(page.locator('#startup-status')).toHaveCount(1);
    expect(analyticsBeforeDay).toBe(false);
  } finally { day.release(); }
  await expect(page.locator('#dashboard-view-overview')).toHaveAttribute('data-rendered-date', today);
  await expect(page.locator('#training-decision > summary')).toBeInViewport();
  await expect(page.locator('#recovery-root .recovery')).toBeAttached();
  expect(analyticsBeforeDay).toBe(false);
  // A direct link opens the disclosure and makes one local read.
  await expect(page.locator('#training-decision')).toHaveJSProperty('open', true);
  await expect.poll(() => decisionReads).toBe(1);
});

test('opening nutrition defers dashboard analytics until its first visit', async ({page}) => {
  await setup(page);
  await page.goto('/#nutrition-overview');
  await expectReady(page,today);
  const contributions=page.locator('#recovery-root .recovery');
  await expect(contributions).toHaveCount(0);
  await page.getByRole('tab',{name:'Laboratorij',exact:true}).click();
  await expect(contributions).toHaveCount(0);
  await page.getByRole('tab',{name:'Pregled',exact:true}).click();
  await expect(contributions).toHaveCount(1);
  await page.getByRole('tab',{name:'Prehrana',exact:true}).click();
  await page.getByRole('tab',{name:'Laboratorij',exact:true}).click();
  await expect(contributions).toHaveCount(1);
});

test('a same-day stale overview stays visible on refresh failure and retries locally',async({page})=>{
  await setup(page);
  let fail=false;
  await page.route('**/api/dashboard?**',route=>fail
    ? route.fulfill({status:503,json:{ok:false,error:'Privremeno nedostupno'}})
    : route.fallback());
  await page.goto('/#nutrition-overview');
  await expectReady(page,today);
  const overview=page.getByRole('tab',{name:'Pregled',exact:true});
  await overview.click();
  const panel=page.locator('#dashboard-view-overview');
  await expect(panel).toHaveAttribute('data-rendered-date',today);
  await page.getByRole('tab',{name:'Prehrana',exact:true}).click();
  await page.clock.setFixedTime(new Date(today+'T12:01:10Z'));
  fail=true;
  await overview.click();
  const shell=page.locator('main.shell');
  await expect(shell).toHaveAttribute('data-day-load','stale');
  await expect(panel.locator('[data-health=hrv]')).toBeVisible();
  await expect(panel.locator('[data-health=hrv]')).toContainText('64');
  await panel.locator('details.ov-more:has(#daily-signals) > summary').click();
  await expect(panel.locator('#today-energy')).toBeVisible();
  await expect(panel.locator('#today-energy')).toHaveText('70');
  await expect(page.locator('#startup-status')).toHaveCount(0);
  fail=false;
  await shell.locator('.dashboard-day-feedback button').click();
  await expect(panel).toHaveAttribute('data-ready-state','ready');
  await expect(panel).toHaveAttribute('data-rendered-date',today);
});

test('returning to a nutrition subsection keeps its date and scroll at a small mobile height',async({page})=>{
  await page.setViewportSize({width:360,height:568});
  await page.emulateMedia({reducedMotion:'reduce'});
  await setup(page);
  const errors:string[]=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto('/#nutrition-diary');
  await expectReady(page,today);
  await page.locator('#date').fill(first);
  await expectReady(page,first);
  // A real user scroll cancels pending deep-link alignment after the date change.
  await page.mouse.move(160,220);
  await page.mouse.wheel(0,-120);
  await page.evaluate(()=>new Promise<void>(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
  await page.evaluate(()=>document.getElementById('app-content')!.scrollTo(0,480));
  const position=await page.evaluate(()=>document.getElementById('app-content')!.scrollTop);
  await page.locator('#dashboard-tab-overview').dispatchEvent('click');
  await expect(page.locator('#dashboard-view-overview')).toHaveAttribute('data-rendered-date',first);
  await page.locator('#dashboard-tab-nutrition').dispatchEvent('click');
  await expectReady(page,first);
  await expect(page).toHaveURL(/#nutrition-diary$/);
  await expect.poll(()=>page.evaluate(p=>Math.abs(document.getElementById('app-content')!.scrollTop-p),position)).toBeLessThan(3);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  expect(errors).toEqual([]);
});
test('local diary and meal entry are usable before slow Garmin energy arrives',async({page})=>{
  await setup(page);
  const energy=barrier(), requested=barrier();
  let energyReads=0;
  await page.route('**/api/nutrition/energy?**',async route=>{
    energyReads++;
    requested.release();
    await energy.wait;
    const date=new URL(route.request().url()).searchParams.get('date');
    await route.fulfill({json:{ok:true,data:{date,status:'available',totalCalories:2100,activeCalories:320,
      workoutStatus:'available',workouts:[{name:'Trening '+date,activeCalories:125}]}}});
  });
  const add=page.getByRole('button',{name:'Dodaj unos · Ručak'});
  const meal=page.getByRole('dialog',{name:'Dodaj obrok'});
  const search=meal.getByRole('searchbox',{name:'Pretraži namirnice'});
  try{
    await page.goto('/#nutrition-overview',{waitUntil:'commit'});
    await requested.wait;
    await expect(add).toBeVisible({timeout:950});
    await expect(page.getByRole('region',{name:'Kalorije po aktivnosti'})).toContainText('Učitavanje Garminovih aktivnosti');
    await add.click();
    await search.fill('Zob');
  }finally{energy.release()}
  await expect(page.getByRole('region',{name:'Kalorije po aktivnosti'})).toContainText('Trening '+today);
  await expect(meal).toBeVisible();
  await expect(search).toHaveValue('Zob');
  expect(energyReads).toBe(1);
});

import {expect, test, type Page} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

test.use({timezoneId:'America/Los_Angeles', serviceWorkers:'block'});

async function trackDays(page:Page) {
  const {dashboardDates} = await mockDashboardApi(page);
  const diary:string[] = [], energy:string[] = [];
  let labReads=0;
  page.on('request',r=>{if(new URL(r.url()).pathname==='/api/lab-reports')labReads++;});
  await page.route('**/api/nutrition/profile', route => route.fulfill({json:{ok:true,data:{version:1}}}));
  await page.route('**/api/nutrition/diary?**', route => {
    const date = new URL(route.request().url()).searchParams.get('date')!;
    diary.push(date);
    const nutrients = {kcal:'630',protein:'35',carbs:'70',fat:'20',fiber:'5'};
    return route.fulfill({json:{ok:true,data:{date,complete:false,entries:[],nutrients,targets:{calories:2000}}}});
  });
  await page.route('**/api/nutrition/energy?**', route => {
    const date = new URL(route.request().url()).searchParams.get('date')!;
    energy.push(date);
    return route.fulfill({json:{ok:true,data:{date,status:'available',totalCalories:2100,
      workoutStatus:'available',workouts:[{name:'Trening '+date,activeCalories:120}]}}});
  });
  return {
    dashboardDates,
    reset() { dashboardDates.length = diary.length = energy.length = labReads = 0; },
    async only(view:string, day:string, expectedLabReads=0) {
      const daily = view === 'nutrition';
      const expectedDashboard = daily || (view==='lab' && !expectedLabReads) ? [] : [day];
      await expect.poll(()=>dashboardDates).toEqual(expectedDashboard);
      expect(labReads).toBe(expectedLabReads);
      expect(diary).toEqual(daily ? [day] : []);
      expect(energy).toEqual(daily ? [day] : []);
    },
  };
}

async function rendered(page:Page, view:string, day:string) {
  await expect(page.locator('#startup-status')).toHaveCount(0);
  await expect(page.locator('#dashboard-tab-'+view)).toHaveAttribute('aria-selected','true');
  await expect(page.locator('#date')).toHaveValue(day);
  if (view === 'nutrition') {
    await expect(page.locator('.daily-calendar time')).toHaveAttribute('datetime',day);
    await expect(page.getByRole('region',{name:'Kalorije po aktivnosti'})).toContainText('Trening '+day);
  } else if (view === 'lab') {
    // Laboratory renders its archive independently of the selected Dashboard date.
    await expect(page.locator('#blood-lab-history')).toContainText('nema spremljenih nalaza');
  } else {
    await expect(page.locator('#dashboard-view-'+view)).toHaveAttribute('data-rendered-date',day);
  }
}

for (const [view,month,offset,legacyKey] of [
  ['overview','2026-07','+02:00','moduleRetryDate'],
  ['performance','2026-01','+01:00','gpsResumeDate'],
  ['nutrition','2026-07','+02:00','nutritionDate'],
  ['lab','2026-01','+01:00','moduleRetryDate'],
]) {
  test(view+' follows Zagreb midnight and ignores '+legacyKey+' on reload', async ({page}) => {
    const before = month+'-14', today = month+'-15';
    await page.clock.install({time:new Date(before+'T23:59:30'+offset)});
    const reads = await trackDays(page);
    await page.goto('/#view-'+view);
    await rendered(page,view,before);
    if(view==='lab')await reads.only(view,before,1);
    reads.reset();
    await page.clock.fastForward(31_000);
    await rendered(page,view,today);
    await reads.only(view,today);

    // Inject each legacy key separately before the first script in the new document runs.
    await page.addInitScript(({key,day}) => {
      history.replaceState({gpsResumeUrl:location.href,[key]:day},'');
    }, {key:legacyKey,day:before});
    reads.reset();
    await page.reload();
    await rendered(page,view,today);
    await reads.only(view,today,view==='lab'?1:0);
  });
}

test('a suspended diary skips missed days and resumes once after the spring clock change', async ({page}) => {
  await page.clock.setFixedTime(new Date('2026-03-27T18:00:00+01:00'));
  const reads = await trackDays(page);
  await page.goto('/#nutrition-overview');
  await rendered(page,'nutrition','2026-03-27');
  await page.evaluate(() => {
    Object.defineProperty(document,'hidden',{configurable:true,value:true});
    Object.defineProperty(document,'visibilityState',{configurable:true,value:'hidden'});
    document.dispatchEvent(new Event('visibilitychange'));
  });
  reads.reset();
  await page.clock.setFixedTime(new Date('2026-03-30T00:02:00+02:00'));
  await page.evaluate(() => {
    Reflect.deleteProperty(document,'hidden');
    Reflect.deleteProperty(document,'visibilityState');
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));
  });
  await rendered(page,'nutrition','2026-03-30');
  await reads.only('nutrition','2026-03-30');
});

test('manual navigation shares one date across tabs but a fresh document starts today', async ({page}) => {
  await page.clock.setFixedTime(new Date('2026-01-15T00:01:00+01:00'));
  const reads = await trackDays(page);
  await page.goto('/#nutrition-overview');
  await rendered(page,'nutrition','2026-01-15');
  await page.getByRole('button',{name:'Prethodni dan',exact:true}).click();
  await rendered(page,'nutrition','2026-01-14');
  for (const view of ['overview','performance','lab','nutrition']) {
    const stored = await page.evaluate(() => {
      document.dispatchEvent(new Event('freeze'));
      const {gpsResumeDate,nutritionDate,moduleRetryDate} = history.state ?? {};
      const checkpoint = JSON.parse(sessionStorage.getItem('gps-tab-resume-v1') ?? 'null');
      return [gpsResumeDate,nutritionDate,moduleRetryDate,checkpoint?.day];
    });
    expect(stored).not.toContain('2026-01-14');
    await page.locator('#dashboard-tab-'+view).click();
    await rendered(page,view,'2026-01-14');
  }
  reads.reset();
  await page.reload();
  await rendered(page,'nutrition','2026-01-15');
  await reads.only('nutrition','2026-01-15');
});

test('refresh after sleep requests only the new Zagreb date without a visibility event', async ({page}) => {
  await page.clock.setFixedTime(new Date('2026-12-31T23:45:00+01:00'));
  const reads = await trackDays(page);
  await page.goto('/');
  await rendered(page,'overview','2026-12-31');
  reads.reset();
  await page.clock.setFixedTime(new Date('2027-01-01T00:02:00+01:00'));
  await page.locator('#refresh').click();
  await rendered(page,'overview','2027-01-01');
  await expect(page.locator('#refresh')).toBeEnabled();
  await reads.only('overview','2027-01-01');
});

test('a meal stays on its original day until the dialog closes', async ({page}) => {
  await page.clock.setFixedTime(new Date('2026-03-29T23:59:50+02:00'));
  const reads = await trackDays(page);
  await page.goto('/#nutrition-overview');
  await rendered(page,'nutrition','2026-03-29');
  await page.getByRole('button',{name:'Dodaj unos · Ručak'}).click();
  const dialog = page.getByRole('dialog',{name:'Dodaj obrok'});
  const search = dialog.getByRole('searchbox',{name:'Pretraži namirnice'});
  await search.fill('Grašak');
  reads.reset();
  await page.clock.setFixedTime(new Date('2026-03-30T00:01:00+02:00'));
  await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  await expect(search).toHaveValue('Grašak');
  await expect(page.locator('#date')).toHaveValue('2026-03-29');
  await dialog.press('Escape');
  await rendered(page,'nutrition','2026-03-30');
  await reads.only('nutrition','2026-03-30');
  await expect(page.locator('#nutrition-diary-heading')).toBeFocused();
});

test('a planned day becomes today even if the date input already matches', async ({page}) => {
  await page.clock.setFixedTime(new Date('2026-04-04T22:00:00+02:00'));
  const reads = await trackDays(page);
  await page.goto('/#nutrition-overview');
  await rendered(page,'nutrition','2026-04-04');
  await page.getByRole('button',{name:'Sljedeći dan',exact:true}).click();
  const future = page.getByText('Unosi za budući datum',{exact:false});
  await expect(future).toBeVisible();
  reads.reset();
  await page.clock.setFixedTime(new Date('2026-04-05T00:01:00+02:00'));
  await page.getByRole('button',{name:'Osvježi prehranu'}).click();
  await rendered(page,'nutrition','2026-04-05');
  await expect(page.locator('.daily-calendar time')).toContainText('Danas,');
  await expect(future).toHaveCount(0);
  await reads.only('nutrition','2026-04-05');
});

test('an unfinished V1 daily note stays with its own date across Zagreb midnight',async({page})=>{
  await page.clock.setFixedTime(new Date('2026-10-25T23:55:00+01:00'));
  const {journalWrites,lifeEventWrites}=await mockDashboardApi(page);
  await page.goto('/#daily-check-in');
  const write=page.locator('#v1-write'), note=page.locator('#v1-note'), date=page.locator('#date');
  await expect(page).toHaveURL(/#overview-today$/);
  await expect(date).toHaveValue('2026-10-25');
  await write.click();await note.fill('Nacrt dnevnika prije ponoći');
  await page.clock.setFixedTime(new Date('2026-10-26T00:01:00+01:00'));
  await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  // A modal editor must keep its original day until the user finishes or saves their draft.
  await expect(date).toHaveValue('2026-10-25');await expect(note).toHaveValue('Nacrt dnevnika prije ponoći');
  await page.getByRole('button',{name:'Sačuvaj skicu',exact:true}).click();
  await page.keyboard.press('Escape');
  await expect(date).toHaveValue('2026-10-26');await expect(note).toBeHidden();
  await write.click();await expect(note).toBeEnabled();await expect(note).toHaveValue('');
  await page.keyboard.press('Escape');
  await date.fill('2026-10-25');await date.press('Tab');
  await expect(page.locator('#dashboard-view-overview')).toHaveAttribute('data-rendered-date','2026-10-25');
  await write.click();await expect(note).toBeEnabled();
  await expect(note).toHaveValue('Nacrt dnevnika prije ponoći');
  expect(journalWrites).toEqual([]);expect(lifeEventWrites).toEqual([]);
});

test('a late Garmin refresh cannot publish the previous day after midnight', async ({page}) => {
  await page.clock.setFixedTime(new Date('2026-07-14T23:59:50+02:00'));
  const reads = await trackDays(page);
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/dashboard?**',async route=>{
    if(new URL(route.request().url()).searchParams.has('force'))await gate;
    await route.fallback();
  });
  await page.goto('/');
  await rendered(page,'overview','2026-07-14');
  const started=page.waitForRequest(request=>request.url().includes('/api/dashboard?') && request.url().includes('force=1'));
  await page.locator('#refresh').click();
  await started;
  await page.clock.setFixedTime(new Date('2026-07-15T00:00:02+02:00'));
  release();
  await rendered(page,'overview','2026-07-15');
  await expect(page.locator('#refresh')).toBeEnabled();
  expect(reads.dashboardDates).toEqual(['2026-07-14','2026-07-14','2026-07-15']);
});

test('returning after two nights abandons a temporary manual selection',async ({page})=>{
  await page.clock.setFixedTime(new Date('2026-04-04T22:00:00+02:00'));
  const reads=await trackDays(page);
  await page.goto('/#nutrition-overview');
  await rendered(page,'nutrition','2026-04-04');
  await page.getByRole('button',{name:'Sljedeći dan',exact:true}).click();
  await expect(page.getByText('Unosi za budući datum',{exact:false})).toBeVisible();
  reads.reset();
  await page.clock.setFixedTime(new Date('2026-04-06T09:00:00+02:00'));
  await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));
  await rendered(page,'nutrition','2026-04-06');
  await expect(page.getByText('Unosi za budući datum',{exact:false})).toHaveCount(0);
  await reads.only('nutrition','2026-04-06');
});

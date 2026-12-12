import { expect, test, type Page } from '@playwright/test';
import { mockDashboardApi, openNutritionSection, setRecipePortions, openRecipeIngredientPicker } from './fixtures';

async function setup(page: Page, section = 'overview') {
  await mockDashboardApi(page);
  await page.route('**/api/nutrition/energy**', route => route.fulfill({ json: { ok: true, data: {
    status: 'unavailable', totalCalories: null, history: [],
  } } }));
  await page.goto('/#nutrition-' + section);
  await expect(page.locator('.nutrition')).toHaveAttribute('aria-busy', 'false');
}

async function go(page: Page, section: string) {
  await openNutritionSection(page, section);
  await expect(page.locator('.nutrition')).toHaveAttribute('aria-busy', 'false');
}

test.describe('Nutrition chart day coverage', () => {
  test.use({ serviceWorkers: 'block' });
  const dates = Array.from({ length: 7 }, (_, i) => `2026-10-${25 + i}`);
  const missingDay = (date: string) => ({ date, complete: false,
    nutrients: { kcal: null, protein: null, carbs: null, fat: null, fiber: null } });

  test('simulates seven diary days with separate calorie budget and Garmin balance',async({page})=>{
    await mockDashboardApi(page);
    const intake=['2000','2400','1900','2100','1800','0',null];
    const targets=['2000','2000','2200','2200','2200','2200',null];
    const days=dates.map((date,index)=>({...missingDay(date),complete:![3,6].includes(index),
      nutrients:{...missingDay(date).nutrients,kcal:intake[index]},targets:{calories:targets[index]}}));
    const total=[2400,2000,null,2000,1800,2300,null];
    const history=dates.map((date,index)=>({date,totalCalories:total[index],provisional:index===5}));
    await page.route('**/api/nutrition/trends/expenditure?**',route=>route.fulfill({json:{ok:true,data:{status:'available',history}}}));
    await page.route('**/api/nutrition/trends/weight?**',route=>route.fulfill({json:{ok:true,data:{status:'available',history:[]}}}));
    await page.route('**/api/nutrition/analytics?**',route=>route.fulfill({json:{ok:true,data:days}}));
    await page.route('**/api/nutrition/energy**',route=>route.fulfill({json:{ok:true,data:{
      date:new URL(route.request().url()).searchParams.get('date'),status:'available',
      history,
    }}}));
    await page.goto('/#nutrition-trends');
    const results=page.locator('.energy-results');
    await expect(results.getByRole('group',{name:'Unos prema osobnom cilju'})).toContainText('500 kcal ispod cilja dnevno');
    await expect(results.getByRole('group',{name:'Unos prema osobnom cilju'})).toContainText('5 / 7 dana');
    await expect(results.getByRole('group',{name:'Unos prema Garminovoj potrošnji'})).toContainText('Unos i potrošnja su približno jednaki');
    await expect(results.getByRole('group',{name:'Unos prema Garminovoj potrošnji'})).toContainText('3 / 7 dana');
    days[0].nutrients.kcal='1700';
    days[5].nutrients.kcal='2500';
    await page.getByRole('button',{name:'Osvježi podatke',exact:true}).click();
    await expect(results.getByRole('group',{name:'Unos prema Garminovoj potrošnji'})).toContainText('100 kcal manje od potrošnje dnevno');
    const energyGraph=page.locator('#nutrition-energy-chart');
    const fills=()=>energyGraph.locator('canvas').first().evaluate(element=>{
      const ctx=(element as HTMLCanvasElement).getContext('2d')!;
      const {width,height}=ctx.canvas;
      const {data}=ctx.getImageData(0,0,width,Math.floor(height*0.73));
      const redColumns=new Set<number>();
      let intake=0,expenditure=0;
      for(let pixel=0;pixel<data.length;pixel+=4){
        if(data[pixel+3]!==255)continue;
        const r=data[pixel],g=data[pixel+1],b=data[pixel+2];
        if(r===255&&g===156&&b===156)redColumns.add((pixel/4)%width);
        if(r===105&&g===215&&b===239)intake++;
        if(r===185&&g===162&&b===250)expenditure++;
      }
      const highlights=[...redColumns].filter(x=>!redColumns.has(x-1)).length;
      return { highlights, intake, expenditure };
    });
    await expect.poll(async()=> (await fills()).highlights).toBe(1);
    await expect.poll(async()=> (await fills()).intake).toBeGreaterThan(300);
    await expect.poll(async()=> (await fills()).expenditure).toBeGreaterThan(20);

    for (const width of [320,390,1440]){
      await page.setViewportSize({width,height:800});
      expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width+1);
    }
    await page.getByRole('button',{name:'1 mjesec',exact:true}).click();
    await expect.poll(async()=> (await fills()).highlights).toBe(0);
    await page.getByRole('button',{name:'7 dana',exact:true}).click();
    await expect.poll(async()=> (await fills()).highlights).toBe(1);
  });

  test('aggregates an entire leap-year range without averaging the monthly averages',async({page})=>{
    await mockDashboardApi(page);
    await page.route('**/api/nutrition/trends/expenditure?**',route=>route.fulfill({json:{ok:true,data:{status:'available',history:[]}}}));
    await page.route('**/api/nutrition/trends/weight?**',route=>route.fulfill({json:{ok:true,data:{status:'available',history:[]}}}));
    await page.route('**/api/nutrition/energy**',route=>route.fulfill({json:{ok:true,data:{
      date:new URL(route.request().url()).searchParams.get('date'),status:'unavailable',history:[],
    }}}));
    await page.route('**/api/nutrition/analytics?**',route=>{
      const {searchParams}=new URL(route.request().url());
      const end=searchParams.get('end')!;
      const rows=[];
      for (const cursor=new Date(searchParams.get('start')+'T00:00:00Z');cursor.toISOString().slice(0,10)<=end;cursor.setUTCDate(cursor.getUTCDate()+1)){
        const day=cursor.toISOString().slice(0,10);
        const kcal=day.startsWith('2023-03')?'2200':day==='2024-02-29'?'1680':null;
        rows.push({...missingDay(day),complete:kcal!==null,nutrients:{...missingDay(day).nutrients,kcal},targets:{calories:'2000'}});
      }
      return route.fulfill({json:{ok:true,data:rows}});
    });
    await page.goto('/#nutrition-trends');
    await page.locator('#date').fill('2024-02-29');
    await page.locator('#date').dispatchEvent('change');
    await page.getByRole('button',{name:'1 godina',exact:true}).click();
    const result=page.locator('.energy-results').getByRole('group',{name:'Unos prema osobnom cilju'});
    await expect(result).toContainText('32 / 366 dana');
    await expect(result).toContainText('184 kcal iznad cilja dnevno');
    const chartData=page.locator('details[data-chart-inspector-for="nutrition-energy-chart"]');
    await chartData.locator('summary').click();
    await expect(chartData.locator('tbody tr')).toHaveCount(12);
  });

  test('compares dated nutrient goals and preserves coverage and declared zero', async ({page}) => {
    await mockDashboardApi(page);
    await page.setViewportSize({width:390,height:844});
    const rows = dates.slice(0, 3).map((date,index) => ({
      ...missingDay(date),complete:true,
      nutrients: { ...missingDay(date).nutrients, fiber: ['35','45',null][index], sugars: index===0?'0':null },
      comparableNutrients: {...missingDay(date).nutrients,carbs:['328','348',null][index]},
      targets:{carbs:['240','260','300'][index],fiber:'30',sugars:'25'},
    }));
    await page.route('**/api/nutrition/analytics?**', route=>route.fulfill({json:{ok:true,data:rows}}));
    await page.route('**/api/nutrition/trends/*?**', route=>route.fulfill({json:{ok:true,data:{status:'available',history:[]}}}));
    await page.goto('/#nutrition-trends');
    const carbs=page.getByRole('button',{name:/^Ugljikohidrati/});
    await expect(carbs).toContainText('338 g / 250 g');
    await expect(carbs).toContainText('Iznad cilja · 2/2');
    await expect(carbs).toContainText('Podaci za 2 / 3 dana');
    await carbs.click();
    await expect(page.locator('.comparison .insight')).toContainText('88 g iznad cilja');
    await expect(page.locator('#nutrition-macro-chart')).toHaveAttribute('aria-label',/Ugljikohidrati.*328 g/);
    const canvas=page.locator('#nutrition-macro-chart canvas').first();
    // Solid fills distinguish the stacked columns from the thin target line.
    const countColor=(rgb:number[])=>canvas.evaluate((element,color)=>{
      const ctx=(element as HTMLCanvasElement).getContext('2d')!;
      const {data}=ctx.getImageData(0,0,ctx.canvas.width,Math.floor(ctx.canvas.height*0.73));
      let count=0;
      for(let pixel=0;pixel<data.length;pixel+=4)
        if(data[pixel]===color[0]&&data[pixel+1]===color[1]&&data[pixel+2]===color[2]&&data[pixel+3]===255)count++;
      return count;
    },rgb);
    await expect.poll(()=>countColor([105,215,239])).toBeGreaterThan(300);
    await expect.poll(()=>countColor([255,156,156])).toBeGreaterThan(300);
    await expect.poll(()=>countColor([185,162,250])).toBeGreaterThan(20);
    await expect(page.locator('#nutrition-macro-chart')).toHaveAttribute('aria-label',/Ugljikohidrati: nema podatka, Cilj: 300 g/);
    await page.getByRole('button',{name:/^Vlakna/}).click();
    await expect.poll(()=>countColor([129,223,172])).toBeGreaterThan(300);

    await expect(page.getByRole('button',{name:/^Vlakna/})).toContainText('Cilj dosegnut');
    await expect(page.getByRole('button',{name:/^Šećeri/})).toContainText('0 g');
    await expect(page.getByRole('button',{name:/^Dodani šećeri/})).toHaveCount(0);
    await page.getByRole('button',{name:'1 godina',exact:true}).click();
    await expect(page.getByRole('heading',{name:'Vlakna · 1 godina',exact:true})).toBeVisible();
    await expect(page.locator('details[data-chart-inspector-for="nutrition-macro-chart"] summary')).toHaveText('Vlakna · Mjesečni prosjeci');
  });

  test('shows an automatically completed weight goal and retains its dated baseline', async ({page}) => {
    await mockDashboardApi(page);
    await page.setViewportSize({width:320,height:680});
    const goal={id:'goal',startedOn:'2026-10-25',startMeasurementOn:'2026-10-24',startKg:'80',targetKg:'75',
      completedOn:null,completedKg:null,cancelledOn:null};
    let created=false;
    await page.route('**/api/nutrition/trends/weight?**', route=>route.fulfill({json:{ok:true,data:{
      status:'available',history:[{date:'2026-10-26',weightKg:78},{date:'2026-10-28',weightKg:75}],
    }}}));
    await page.route('**/api/nutrition/trends/weight-goals', route=>{
      if(route.request().method()==='POST'){
        expect(route.request().postDataJSON()).toEqual({targetKg:'75.0'});
        created=true;
        return route.fulfill({json:{ok:true,data:goal}});
      }
      return route.fulfill({json:{ok:true,data:created?[goal]:[]}});
    });
    await page.route('**/api/nutrition/trends/weight-goals/sync', route=>route.fulfill({json:{ok:true,data:[
      {...goal,completedOn:'2026-10-28',completedKg:'75'},
    ]}}));
    await page.goto('/#nutrition-trends');
    await page.locator('#date').fill('2026-10-31');
    await page.locator('#date').dispatchEvent('change');
    const settings=page.getByRole('region',{name:'Cilj tjelesne mase'});
    await settings.getByRole('button',{name:'Postavi cilj mase'}).click();
    await settings.getByLabel('Ciljna masa · kg').fill('75,0');
    await settings.getByRole('button',{name:'Spremi cilj mase'}).click();
    await expect(settings).toContainText('početna masa 80 kg');
    await expect(page.locator('#nutrition-weight-chart canvas').first()).toBeVisible();
    await page.getByRole('button',{name:'Osvježi podatke',exact:true}).click();
    await expect(settings).toContainText('✓ Ostvaren cilj od 75 kg');
    await settings.getByText('Povijest ciljeva · 1').click();
    await expect(settings).toContainText('ostvareno 28. lis 2026.');
  });

  test('changes the shared range and refreshes Garmin weight independently of the diary', async ({ page }) => {
    await mockDashboardApi(page);
    await page.clock.install();
    await page.setViewportSize({ width: 320, height: 680 });
    const queries: string[] = [];
    let latest = 79.4;
    await page.route('**/api/nutrition/trends/weight?**', route => route.fulfill({ json: { ok: true, data: {
      status: 'available', history: [{ date: '2025-05-04', weightKg: 84.2 }, { date: '2026-03-30', weightKg: latest }],
    } } }));
    await page.route('**/api/nutrition/trends/expenditure?**', route => route.fulfill({ json: { ok: true, data: {
      status: 'available', history: [{ date: '2025-04-04', totalCalories: 2100 }],
    } } }));
    await page.route('**/api/nutrition/energy**', route => route.fulfill({ json: { ok: true, data: {
      date: new URL(route.request().url()).searchParams.get('date'), status: 'available', history: [],
    } } }));
    await page.route('**/api/nutrition/analytics?**', route => {
      const { searchParams } = new URL(route.request().url());
      const start = searchParams.get('start')!;
      queries.push(start);
      return route.fulfill({ json: { ok: true, data: [missingDay(start), missingDay(searchParams.get('end')!)] } });
    });
    await page.goto('/#nutrition-trends');
    await page.locator('#date').fill('2026-03-31');
    await page.locator('#date').dispatchEvent('change');
    const weight = page.getByRole('article').filter({ has: page.getByRole('heading', { name: 'Tjelesna masa' }) });
    await expect(weight).toContainText('79,4');
    await expect(weight.locator('canvas')).toBeVisible();
    for (const [label, start] of [
      ['7 dana', '2026-03-25'], ['1 mjesec', '2026-03-01'], ['3 mjeseca', '2026-01-01'],
      ['6 mjeseci', '2025-10-01'], ['1 godina', '2025-04-01'],
    ]) {
      await page.getByRole('button', { name: label, exact: true }).click();
      await expect.poll(() => queries.at(-1)).toBe(start);
      await expect(page.getByRole('heading', { name: 'Unos i potrošnja · ' + label })).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Ugljikohidrati · ' + label, exact: true })).toBeVisible();
    }
    await expect(weight).toContainText('mjerenja: 2');
    const readings = weight.locator('details[data-chart-inspector-for="nutrition-weight-chart"]');
    await readings.locator('summary').click();
    await expect(readings.locator('tbody tr')).toHaveCount(2);
    latest = 79.1;
    const refresh = page.waitForRequest(request => request.url().includes('/trends/weight?') && request.url().includes('force=true'));
    await page.locator('#refresh').click();
    await refresh;
    await expect(weight).toContainText('79,1');
    latest = 78.9;
    await page.clock.fastForward(5 * 60 * 1000);
    await expect(weight).toContainText('78,9');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(321);
  });
  test('shows only the dated weight outside the range and restores the chart for matching dates',async({page})=>{
    await mockDashboardApi(page);
    await page.setViewportSize({width:320,height:680});
    await page.route('**/api/nutrition/trends/weight?**',route=>{
      const end=new URL(route.request().url()).searchParams.get('end');
      return route.fulfill({json:{ok:true,data:end==='2026-03-31'
        ?{status:'available',history:[{date:'2026-01-12',weightKg:80.5}]}
        :{status:'available',history:[],latest:{date:'2024-06-05',weightKg:81.3}}}});
    });
    await page.route('**/api/nutrition/trends/expenditure?**',route=>route.fulfill({json:{ok:true,data:{status:'available',history:[]}}}));
    await page.route('**/api/nutrition/analytics?**',route=>route.fulfill({json:{ok:true,data:[]}}));
    await page.route('**/api/nutrition/energy**',route=>route.fulfill({json:{ok:true,data:{status:'unavailable',history:[]}}}));
    await page.goto('/#nutrition-trends');
    const date=page.locator('#date');
    const setDate=async(value:string)=>{
      await date.fill(value);
      await date.dispatchEvent('change');
    };
    await setDate('2026-03-31');
    const weight=page.getByRole('article').filter({has:page.getByRole('heading',{name:'Tjelesna masa',exact:true})});
    for(const range of ['7 dana','1 mjesec']){
      await page.getByRole('button',{name:range,exact:true}).click();
      await expect(weight).toContainText('80,5 kg');
      await expect(weight.locator('time')).toHaveAttribute('datetime','2026-01-12');
      await expect(weight).toContainText('Nema vaganja u odabranom razdoblju.');
      await expect(weight.locator('canvas')).not.toBeVisible();
    }
    await page.getByRole('button',{name:'1 godina',exact:true}).click();
    await expect(weight).toContainText('mjerenja: 1');
    await expect(weight.locator('canvas')).toBeVisible();
    await expect(weight.getByText('Zadnje Garminovo vaganje')).toHaveCount(0);
    await setDate('2025-03-31');
    await expect(weight).toContainText('81,3 kg');
    await expect(weight.locator('time')).toHaveAttribute('datetime','2024-06-05');
    await expect(weight.locator('canvas')).not.toBeVisible();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(321);
  });

  const scenarios = [
    { name: 'no rows', count: 0, values: [], expected: 'Nema dana za prikaz' },
    { name: 'all missing', count: 7, values: [], expected: '7 dana · bez dostupnih vrijednosti' },
    { name: 'partial', count: 7, values: [0, 100, null, null, null, null, null], expected: '7 dana · 3 dana s vrijednostima' },
    { name: 'all zero', count: 7, values: [0, 0, 0, 0, 0, 0, 0], expected: '7 dana · svi dani imaju dostupne vrijednosti' },
    { name: 'single missing', count: 1, values: [], expected: '1 dan · bez dostupnih vrijednosti' },
  ];

  for (const scenario of scenarios) {
    test(scenario.name, async ({ page }, testInfo) => {
      await mockDashboardApi(page);
      const rows = dates.slice(0, scenario.count).map((date, index) => ({ ...missingDay(date),
        nutrients: { ...missingDay(date).nutrients, kcal: scenario.values[index] ?? null } }));
      await page.route('**/api/nutrition/analytics?**', route => route.fulfill({ json: { ok: true, data: rows } }));
      await page.route('**/api/nutrition/energy**', route => route.fulfill({ json: { ok: true, data: {
        date: new URL(route.request().url()).searchParams.get('date'), status: 'unavailable', totalCalories: null,
        // The same day has two series; a third day has only expenditure.
        history: scenario.name === 'partial' ? [{ date: dates[1], totalCalories: 2000 }, { date: dates[5], totalCalories: 2500 }] : [],
      } } }));
      await page.goto('/#nutrition-trends');
      const chart = page.locator('#nutrition-energy-chart');
      const inspector = page.locator('details[data-chart-inspector-for="nutrition-energy-chart"]');
      await expect(inspector.locator('summary')).toHaveText('Unos i potrošnja · ' + scenario.expected);
      expect(await inspector.locator('summary').evaluate(node => parseFloat(getComputedStyle(node).fontSize))).toBeGreaterThanOrEqual(12);
      await expect(chart).toHaveAttribute('aria-label', new RegExp(scenario.expected.replace(/[.*+?^$()|[\]\\]/g, '\\$&')));
      await inspector.locator('summary').click();
      await expect(inspector.locator('tbody tr')).toHaveCount(scenario.count);
      if (scenario.name === 'all zero' || scenario.name === 'partial') {
        await expect(chart.locator('canvas')).toBeVisible();
        await expect(inspector.locator('tbody tr').first()).toContainText('0 kcal');
        await chart.focus();
        await page.keyboard.press('Home');
        await expect(chart).toHaveAttribute('aria-label', /Odabrano:.*Unos: 0 kcal/);
      } else {
        await expect(chart.locator('.empty-chart')).toHaveText(scenario.expected);
        if (scenario.count) await expect(inspector.locator('tbody tr').first()).toContainText('nema podatka');
      }
      if (scenario.name === 'all missing' || scenario.name === 'partial') {
        const panel = page.locator('.nutrition article').filter({ has: page.getByRole('heading', { name: 'Unos i potrošnja · 7 dana', exact: true }) });
        for (const width of [1280, 390]) {
          await page.setViewportSize({ width, height: 844 });
          await panel.scrollIntoViewIfNeeded();
          await panel.screenshot({ path: testInfo.outputPath(`nutrition-${scenario.name.replace(' ', '-')}-${width}.png`) });
          const dimensions = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
          expect(dimensions[0]).toBeLessThanOrEqual(dimensions[1] + 1);
        }
      }
    });
  }

  test('refreshes coverage after date changes and returning to the overview', async ({ page }) => {
    await mockDashboardApi(page);
    let rows: unknown[] = dates.map(missingDay);
    await page.route('**/api/nutrition/analytics?**', route => route.fulfill({ json: { ok: true, data: rows } }));
    await page.route('**/api/nutrition/energy**', route => route.fulfill({ json: { ok: true, data: { date: new URL(route.request().url()).searchParams.get('date'), totalCalories: null, history: [] } } }));
    await page.goto('/#nutrition-trends');
    const summary = page.locator('details[data-chart-inspector-for="nutrition-energy-chart"] > summary');
    await expect(summary).toContainText('7 dana · bez dostupnih vrijednosti');
    rows = dates.map(date => ({ ...missingDay(date), nutrients: { ...missingDay(date).nutrients, kcal: '0' } }));
    await page.locator('#date').fill('2020-01-06');
    await page.locator('#date').press('Tab');
    await expect(summary).toContainText('svi dani imaju dostupne vrijednosti');
    await go(page, 'overview');
    rows = [];
    await go(page, 'trends');
    await expect(summary).toContainText('Nema dana za prikaz');
  });

  test('counts valid zero but excludes absent and malformed values across Nutrition charts', async ({ page }) => {
    await mockDashboardApi(page);
    const rows = dates.map((date, index) => ({ date, complete: true, nutrients:
      index === 0 ? { kcal: '0', protein: '0', carbs: null, fat: null, fiber: null }
        : index === 1 ? { kcal: 'bad', protein: 'bad' }
        : index === 2 ? {} : { kcal: null, protein: null, fat: null },
    }));
    await page.route('**/api/nutrition/analytics?**', route => route.fulfill({ json: { ok: true, data: rows } }));
    await page.route('**/api/nutrition/energy**', route => route.fulfill({ json: { ok: true, data: {
      date: new URL(route.request().url()).searchParams.get('date'), history: [{ date: dates[0], totalCalories: 0 }], totalCalories: null,
    } } }));
    await page.goto('/#nutrition-trends');
    await page.getByRole('button',{name:/^Proteini/}).click();
    for (const id of ['nutrition-energy-chart', 'nutrition-macro-chart', 'nutrition-balance-chart']) {
      const inspector = page.locator(`details[data-chart-inspector-for="${id}"]`);
      await expect(inspector.locator('summary')).toContainText('7 dana · 1 dan s vrijednostima');
      if (id === 'nutrition-balance-chart') {
        const summary = page.getByText('Graf kalorijskih razlika', { exact: true });
        const disclosure = summary.locator('..');
        await expect(disclosure).toHaveJSProperty('open', true);
        await summary.click();
        await expect(disclosure).toHaveJSProperty('open', false);
        await summary.click();
        await expect(disclosure).toHaveJSProperty('open', true);
      }
      await inspector.locator('summary').click();
      await expect(inspector.locator('tbody tr')).toHaveCount(7);
      await expect(inspector.locator('tbody tr').first()).toContainText('0');
      await expect(inspector.locator('tbody tr').nth(1)).toContainText('nema podatka');
      await expect(inspector.locator('tbody')).not.toContainText('NaN');
    }
  });
});

test('shopping previews and late errors stay in their action context', async ({ page }) => {
  await setup(page, 'shopping');
  const preview=page.getByText('Nema izračunatih manjkova za odabrano razdoblje.',{exact:true});
  await page.getByRole('button', { name: 'Izračunaj manjkove' }).click();
  await expect(preview).toBeVisible();
  await go(page, 'overview');
  await expect(preview).toHaveCount(0);
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Manjkovi za odabrano razdoblje' })).toBeVisible();
  for (const status of [200, 422]) {
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    await page.route('**/api/nutrition/shopping/preview?includeToken=true', async route => {
      await gate;
      await route.fulfill({ status, json: status === 200 ? { ok: true, data: { items:[], token:'a'.repeat(64) } } : { detail: 'Testna pogreška kupovine' } });
    });
    const sent = page.waitForRequest('**/api/nutrition/shopping/preview?includeToken=true');
    await page.getByRole('button', { name: 'Izračunaj manjkove' }).click();
    await sent;
    await openNutritionSection(page, 'overview');
    release();
    await expect(page.locator('.nutrition')).toHaveAttribute('aria-busy', 'false');
    await expect(preview).toHaveCount(0);
    await expect(page.locator('.nutrition [role="status"], .nutrition [role="alert"]')).toHaveCount(0);
    await go(page, 'shopping');
    await page.unroute('**/api/nutrition/shopping/preview?includeToken=true');
  }
  await page.getByRole('button', { name: 'Izračunaj manjkove' }).click();
  await expect(preview).toBeVisible();
  await page.locator('#date').fill('2018-03-12');
  await page.locator('#date').press('Tab');
  await expect(preview).toHaveCount(0);
});

test('nutrition chart descriptions and tables preserve missing values and zero in Croatian', async ({ page }) => {
  await mockDashboardApi(page);
  const nutrients = (kcal: string | null) => ({ kcal, protein: kcal, carbs: kcal, fat: kcal, fiber: null });
  await page.route('**/api/nutrition/analytics?**', route => route.fulfill({ json: { ok: true, data: [
    { date: '2026-10-29', nutrients: nutrients(null), complete: false },
    { date: '2026-10-30', nutrients: nutrients('0'), complete: true },
    { date: '2026-10-31', nutrients: nutrients('100'), complete: true },
  ] } }));
  await page.route('**/api/nutrition/energy**', route => route.fulfill({ json: { ok: true, data: {
    date: '2026-10-31', totalCalories: 2000, history: [
      { date: '2026-10-29', totalCalories: null }, { date: '2026-10-30', totalCalories: 0 },
      { date: '2026-10-31', totalCalories: 2000 },
    ],
  } } }));
  await page.goto('/#nutrition-trends');
  const chart = page.locator('#nutrition-energy-chart');
  await expect(chart.locator('canvas')).toBeVisible();
  await expect(chart).toHaveAttribute('aria-label', /Unos i potrošnja.*nema podatka.*0 kcal/);
  const labels = await chart.evaluate(node => [node.getAttribute('aria-label'), ...Array.from(node.querySelectorAll('[aria-label]')).map(n => n.getAttribute('aria-label'))]);
  expect(labels.join(' ')).not.toMatch(/NaN|This is|chart with|series in/i);
  expect(labels.join(' ')).toContain('nema podatka');
  const inspector = page.locator('details[data-chart-inspector-for="nutrition-energy-chart"]');
  await inspector.locator('summary').click();
  await expect(inspector.locator('tbody tr').nth(0)).toContainText('nema podatka');
  await expect(inspector.locator('tbody tr').nth(1)).toContainText('0 kcal');
  await chart.focus();
  await page.keyboard.press('Home');
  await expect(chart).toHaveAttribute('aria-label', /Odabrano:.*nema podatka/);
  await page.keyboard.press('ArrowRight');
  await expect(chart).toHaveAttribute('aria-label', /Odabrano:.*Unos: 0 kcal/);
  await page.keyboard.press('Escape');
  await chart.locator('canvas').hover({ position: { x: 220, y: 90 } });
  await expect(chart.locator('.dashboard-chart-tooltip')).not.toContainText('NaN');
});

test('nutrition empty shopping explains manual lists and clears stale dated previews', async ({ page, request }) => {
  const response = await request.post('/api/nutrition/foods', { headers: { 'Idempotency-Key': crypto.randomUUID() }, data: {
    name: 'Ručna stavka ' + crypto.randomUUID(), source: 'Izmišljena deklaracija', nutrients: { kcal: '100' },
  } });
  expect(response.ok()).toBeTruthy();
  const food = (await response.json()).data;
  await setup(page, 'shopping');
  await page.locator('#date').fill('2018-04-02');
  await page.locator('#date').press('Tab');
  await expect(page.locator('.nutrition')).toHaveAttribute('aria-busy', 'false');
  await page.getByRole('button', { name: 'Izračunaj manjkove' }).click();
  await expect(page.locator('.nutrition')).toContainText('Nema izračunatih manjkova za odabrano razdoblje.');
  await page.getByRole('button', { name: 'Izradi praznu listu' }).click();
  await expect(page.locator('.nutrition')).toHaveAttribute('aria-busy', 'false');
  const manual = page.locator('.nutrition summary').filter({ hasText: 'Ručno dodaj namirnicu' }).last();
  await expect(manual).toBeVisible();
  const list = manual.locator('..');
  if (await list.getAttribute('open') === null) await manual.click();
  await list.getByRole('combobox', { name: 'Namirnica', exact: true }).selectOption(food.id);
  await list.getByLabel('Količina', { exact: true }).fill('50');
  const add = list.getByRole('button', { name: 'Dodaj na listu' });
  await add.focus();
  await expect(add).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('.nutrition')).toContainText(food.name + ' · 50 g');
  await page.locator('#date').fill('2018-04-03');
  await page.locator('#date').press('Tab');
  await expect(page.getByRole('button', { name: 'Izradi praznu listu' })).toHaveCount(0);
});

test('nutrition complete user flow creates food receipt recipe batch diary and shopping on mobile', async ({ page, request }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setup(page, 'catalog');
  await page.locator('#date').fill('2018-05-07');
  await page.locator('#date').press('Tab');
  const name = 'UX namirnica ' + crypto.randomUUID();
  const editor = page.locator('.nutrition details').filter({ has: page.locator('summary').filter({ hasText: /^Nova namirnica$/ }) });
  await editor.locator(':scope > summary').click();
  await editor.getByRole('button', { name: 'Spremi', exact: true }).click();
  expect(await editor.getByLabel('Naziv', { exact: true }).evaluate(input => (input as HTMLInputElement).validity.valueMissing)).toBeTruthy();
  await editor.getByLabel('Naziv', { exact: true }).fill(name);
  await editor.getByLabel('Izvor podataka', { exact: true }).fill('Izmišljena deklaracija');
  for (const [label, value] of [['Energija · kcal', '400'], ['Proteini · g', '10'], ['Ugljikohidrati · g', '60'], ['Masti · g', '8'], ['Vlakna · g', '5']]) {
    await editor.getByLabel(label + ' na 100 g', { exact: true }).fill(value);
  }
  await editor.getByLabel('Definicija ugljikohidrata').selectOption('eu_available');
  await editor.getByRole('button', { name: 'Spremi', exact: true }).click();
  await go(page, 'inventory');
  await page.getByRole('button',{name:'Zaprimi namirnicu'}).click();
  const receipt = page.getByRole('dialog', { name: 'Prijem namirnica' });
  await expect(receipt.getByRole('combobox', { name: 'Namirnica', exact: true })).toContainText(name);
  await receipt.getByRole('combobox', { name: 'Namirnica', exact: true }).selectOption({ label: name + ' · g' });
  await receipt.getByLabel('Količina za prijem · g', { exact: true }).fill('200');
  await receipt.getByLabel('Datum stvarnog primitka').fill('2018-05-06');
  await receipt.getByLabel('Nabavna cijena ukupno · EUR').fill('4');
  await receipt.getByLabel('Količina za prijem · g', { exact: true }).fill('-1');
  await receipt.getByRole('button', { name: 'Potvrdi prijem' }).click();
  await expect(page.locator('.nutrition [role="alert"]')).toBeVisible();
  await receipt.getByLabel('Količina za prijem · g', { exact: true }).fill('200');
  await receipt.getByRole('button', { name: 'Potvrdi prijem' }).click();
  await expect(page.locator('.nutrition')).toHaveAttribute('aria-busy', 'false');
  const inventory = async () => (await (await request.get('/api/nutrition/inventory')).json()).data;
  const raw = (await inventory()).find((lot: { name: string }) => lot.name === name);
  expect(raw.quantity).toBe('200');
  await go(page, 'catalog');
  await page.locator('.nutrition summary').filter({ hasText: /^Katalog namirnica/ }).click();
  await page.locator('.nutrition-row').filter({ hasText: name }).getByRole('button', { name: 'Uredi', exact: true }).click();
  const edit = page.locator('.nutrition details').filter({ has: page.locator('summary').filter({ hasText: /^Uredi namirnicu$/ }) });
  await expect(edit.getByLabel('Proteini · g na 100 g', { exact: true })).toHaveValue('10');
  await edit.getByRole('button', { name: 'Spremi novu verziju' }).click();
  await expect(page.locator('.nutrition summary').filter({ hasText: /^Nova namirnica$/ })).toBeVisible();
  await go(page, 'recipes');
  await page.getByText('Novi recept',{exact:true}).click();
  const recipeName = 'UX recept ' + crypto.randomUUID();
  await page.getByLabel('Naziv', { exact: true }).fill(recipeName);
  await setRecipePortions(page,'2');
  await openRecipeIngredientPicker(page);
  await page.getByRole('searchbox', { name:'Pronađi sastojak' }).fill(name);
  await page.getByRole('list',{name:'Pronađeni sastojci'}).getByRole('button').click();
  await page.getByLabel('Količina novog sastojka · g').fill('100');
  await page.getByRole('button', { name: 'Dodaj sastojak', exact: true }).click();
  await page.getByLabel('Upute za pripremu · svaki korak u novom retku').fill('Pomiješaj izmišljenu namirnicu.');
  await page.getByRole('button', { name: 'Spremi recept', exact: true }).click();
  await expect(page.locator('.nutrition article').filter({ has: page.getByRole('heading', { name: recipeName, exact: true }) })).toContainText('200 kcal');
  const recipe = (await (await request.get('/api/nutrition/recipes')).json()).data.find((item:{name:string})=>item.name===recipeName);
  async function seedLegacyPlan(portions:string){
    const response=await request.post('/api/nutrition/plan/entries',{
      data:{date:'2018-05-07',meal:'lunch',recipeVersionId:recipe.versionId,portions},
      headers:{'Idempotency-Key':crypto.randomUUID()},
    });
    expect(response.ok(),await response.text()).toBe(true);
  }
  await seedLegacyPlan('2');
  expect((await inventory()).find((l: { id: string }) => l.id === raw.id).quantity).toBe('200');
  await go(page, 'shopping');
  await page.getByRole('button', { name: 'Izračunaj manjkove' }).click();
  await expect(page.locator('.nutrition')).toContainText('Nema izračunatih manjkova za odabrano razdoblje.');
  await go(page, 'prep');
  await page.getByRole('combobox', { name: 'Recept', exact: true }).selectOption({ label: recipeName });
  await page.getByLabel('Porcije', { exact: true }).fill('2');
  await page.getByRole('button', { name: 'Provjeri pripremu' }).click();
  await page.getByRole('button', { name: 'Potvrdi kuhanje i potrošnju sastojaka' }).click();
  await expect(page.getByRole('link',{name:'Otvori gotove porcije'})).toBeVisible();
  let lots = await inventory();
  expect(lots.find((l: { id: string }) => l.id === raw.id).quantity).toBe('100');
  const portion = lots.find((l: { name: string }) => l.name === recipeName);
  expect(portion.quantity).toBe('2');
  await page.getByRole('link', { name: 'Otvori gotove porcije' }).click();
  await page.locator('.nutrition article').filter({ has: page.getByRole('heading', { name: recipeName, exact: true }) }).getByRole('link', { name: 'Zabilježi konzumaciju' }).click();
  await page.getByLabel(/Količina ·/).fill('0.5');
  await page.getByRole('button', { name: 'Potvrdi unos' }).click();
  await expect(page.getByRole('dialog',{name:'Dodaj obrok'})).toBeHidden();
  lots = await inventory();
  expect(lots.find((l: { id: string }) => l.id === portion.id).quantity).toBe('1.5');
  const diary = (await (await request.get('/api/nutrition/diary?date=2018-05-07')).json()).data;
  expect(diary.entries.find((e: { name: string }) => e.name === recipeName).nutrients.kcal).toBe('100');
  await seedLegacyPlan('6');
  await go(page, 'shopping');
  await page.getByRole('button', { name: 'Izračunaj manjkove' }).click();
  await expect(page.locator('.nutrition')).toContainText(name + ': nedostaje 225 g');
  await expect(page.getByRole('button', { name: 'Spremi novu listu' })).toBeVisible();
  const dimensions = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
  expect(dimensions[0]).toBeLessThanOrEqual(dimensions[1] + 1);
  await page.screenshot({ path: 'tmp/nutrition-ux-mobile.png' });
});

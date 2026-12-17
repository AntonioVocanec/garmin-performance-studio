import { expect, test, type Page } from '@playwright/test';
import { mockDashboardApi } from './fixtures';

const A = '2026-11-14', B = '2026-11-13', C = '2026-11-12';
const card = (page: Page) => page.locator('article.daily-energy');
async function openDaily(page: Page) {
  const toggle=page.getByRole('button',{name:/Dnevna potrošnja/});
  await expect(toggle).toBeVisible();
  if(await toggle.getAttribute('aria-expanded')!=='true') await toggle.click();
}
const balance = (page: Page) => card(page).locator('p').filter({ hasText: 'Razlika (unos − potrošnja)' });
const choose = async (page: Page, date: string) => {
  await page.locator('#date').fill(date);
  await page.locator('#date').press('Tab');
};

function gate() {
  let open!: () => void;
  const wait = new Promise<void>(resolve => { open = resolve; });
  return { wait, open };
}

async function setup(page: Page) {
  await mockDashboardApi(page);
  await page.clock.setFixedTime(new Date(A + 'T12:00:00Z'));
  const calls: string[] = [];
  const holds = new Map<string, ReturnType<typeof gate>>();
  const totals = new Map<string, number | null>([[A, 2300], [B, 1700], [C, 0]]);
  const responseDates = new Map<string, string>();
  const diaryDates = new Map<string, string>();
  await page.route('**/api/nutrition/diary?*', route => {
    const day = new URL(route.request().url()).searchParams.get('date')!;
    return route.fulfill({ json: { ok: true, data: {
      date: diaryDates.get(day) ?? day, entries: [], complete: true, targets: {},
      nutrients: { kcal: '2000', protein: '70', fat: '50', carbs: '200', fiber: '20' },
    } } });
  });
  await page.route('**/api/nutrition/energy?*', async route => {
    const day = new URL(route.request().url()).searchParams.get('date')!;
    calls.push(day);
    const total = totals.get(day);
    await holds.get(day)?.wait;
    await route.fulfill({ json: { ok: true, data: {
      date: responseDates.get(day) ?? day, source: 'Garmin test', status: total == null ? 'unavailable' : 'available',
      provisional: day === A, fetchedAt: null, totalCalories: total ?? null,
      activeCalories: null, restingCalories: null, localEstimate: null, history: [],
    } } });
  });
  await page.goto('/#nutrition-trends');
  await openDaily(page);
  await expect(balance(page)).toHaveText(/[-−]300 kcal/);
  return { calls, holds, totals, responseDates, diaryDates };
}

test('energy and diary follow the date selected outside Nutrition without flashing the old balance', async ({page}) => {
  const state = await setup(page);
  await page.getByRole('tab', {name:'Pregled', exact:true}).click();
  await choose(page, B);
  // Observe every rendered update while this date is selected, including updates
  // between Playwright assertions. Hidden sections do not count as a display.
  await page.evaluate(() => {
    const root = document.querySelector<HTMLElement>('.nutrition')!;
    new MutationObserver(() => {
      const row = [...root.querySelectorAll('p')].find(p => p.textContent?.startsWith('Razlika (unos − potrošnja)'));
      if (row?.getClientRects().length && /[-−]300 kcal/.test(row.textContent ?? ''))
        root.dataset.wrongBalanceSeen = 'true';
    }).observe(root, {subtree:true, childList:true, characterData:true});
  });
  const paused = gate();
  state.holds.set(B, paused);
  try {
    await page.getByRole('tab', {name:'Prehrana', exact:true}).click();
    await page.locator('.navigation-dock a[href="#nutrition-trends"]').click();
  await openDaily(page);
    await expect(balance(page)).toHaveText(/— kcal/);
    await expect(card(page).locator('strong')).toHaveText(/— kcal/);
  } finally { paused.open(); }
  await expect(balance(page)).toHaveText(/ 300 kcal$/);
  await expect(card(page).locator('time')).toHaveAttribute('datetime',B);
  await expect(page.locator('.nutrition')).not.toHaveAttribute('data-wrong-balance-seen', 'true');
  expect(state.calls.at(-1)).toBe(B);
});

test('uses one shared range above daily energy and weight', async ({page}) => {
  await setup(page);
  await page.setViewportSize({width:390,height:844});
  const context=card(page);
  const range=page.getByRole('group',{name:'Razdoblje trendova'});
  const weight=page.getByRole('button',{name:/Tjelesna masa/});
  await expect(context.getByText('Garmin · Dosad',{exact:false})).toBeVisible();
  const top=async(locator:typeof context)=>(await locator.boundingBox())!.y;
  expect(await top(context)).toBeLessThan(await top(weight));
  expect(await top(range)).toBeLessThan(await top(context));
  await range.getByRole('button',{name:'1 mjesec',exact:true}).click();
  await expect(context.locator('time')).toHaveAttribute('datetime',A);
  await expect(context.locator('strong')).toHaveText('2.300 kcal');
});

test('separates active and resting energy from the full day projection across viewport sizes', async ({page},info) => {
  await mockDashboardApi(page);
  await page.clock.setFixedTime(new Date(A+'T12:00:00Z'));
  const history=Array.from({length:7},(_,i)=>({date:'2026-11-'+String(i+8).padStart(2,'0'),totalCalories:i===6?1083:2900+i*75}));
  const days=history.map(({date},i)=>({
    date,complete:i<6,entries:[],nutrients:{kcal:i===6?'2141':String(2200+105*i),protein:'119',carbs:'380',fat:'88',sugars:'58',saturatedFat:'12',fiber:null},
    partialNutrients:{fiber:'25.7'},targets:{calories:'2900',protein:'199',carbs:'438',fat:'71',fiber:'30'},
  }));
  await page.route('**/api/nutrition/diary?*',route=>route.fulfill({json:{ok:true,data:days[6]}}));
  await page.route('**/api/nutrition/analytics?*',route=>route.fulfill({json:{ok:true,data:days}}));
  await page.route('**/api/nutrition/trends/weight?*',route=>route.fulfill({json:{ok:true,data:{
    status:'available',history:[],latest:{date:'2026-11-01',weightKg:70.5}
  }}}));
  await page.route('**/api/nutrition/energy?*',route=>route.fulfill({json:{ok:true,data:{
    date:A,status:'available',provisional:true,totalCalories:1083,activeCalories:313,restingCalories:770,localEstimate:2406,history
  }}}));
  await page.goto('/#nutrition-trends');
  await openDaily(page);
  const current=card(page);
  await expect(page.getByRole('button',{name:/Dnevna potrošnja/})).toContainText('≈ 2.406 kcal');
  await expect(current.locator('strong')).toHaveText('≈ 2.406 kcal');
  await expect(current.locator('.readings b')).toHaveText(['313 kcal','2.093 kcal']);
  await expect(current.getByRole('region',{name:'Procjena za cijeli dan'})).toContainText('mirovanje za cijeli jučerašnji dan');
  await expect(current).not.toContainText('770 kcal');
  await expect(current).not.toContainText('1.083 kcal');
  await expect(current).toContainText('Unos prema procjeni za cijeli dan −265 kcal');
  await expect(current).not.toContainText('Potrošnja do zadnje sinkronizacije');
  await expect(page.getByText('Prosjek dnevno iz evidentiranih unosa.',{exact:false})).toHaveCount(0);
  await expect(page.locator('#nutrition-macro-chart canvas').first()).toBeVisible();
  await expect(page.getByRole('button',{name:/^Vlakna/})).toContainText('≥ 25,7 g');
  const macros=page.getByRole('heading',{name:'Ugljikohidrati · 7 dana',exact:true});
  for(const width of [320,360,390,430,768,862,1366]){
    await page.setViewportSize({width,height:width<768?844:1024});
    await page.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
    for(const id of ['nutrition-macro-chart','nutrition-energy-chart']){
      const chart=page.locator('#'+id+' canvas').first();
      await expect.poll(()=>chart.evaluate(el=>{
        const {width,height}=el as HTMLCanvasElement;
        const pixels=(el as HTMLCanvasElement).getContext('2d')!.getImageData(0,0,width,Math.floor(height*.6)).data;
        let filled=0;
        for(let i=0;i<pixels.length;i+=4){
          if(pixels[i]===105 && pixels[i+1]===215 && pixels[i+2]===239)filled++;
        }
        return filled;
      })).toBeGreaterThan(100);
    }
    const ratio=await current.locator('.energy-split').evaluate(e=>{
      const part=e.firstElementChild!.getBoundingClientRect();
      if(!part.height)return 0;
      return part.width/e.getBoundingClientRect().width;
    });
    expect(ratio).toBeCloseTo(313/2406,2);
    const overflow=await page.locator('#app-content,.nutrition .panel,.nutrition .metric,.nutrition .periods button').evaluateAll(elements=>
      elements.filter(e=>e.clientWidth>0 && e.scrollWidth>e.clientWidth+1).map(e=>e.className));
    expect(overflow,String(width)).toEqual([]);
    if([320,390,862,1366].includes(width)){
      for(const [name,target] of [['energy',current],['macros',macros],['period',page.locator('.periods')],['intake',page.getByRole('heading',{name:/^Unos i potrošnja ·/})]] as const){
        await target.evaluate(e=>e.scrollIntoView({block:'start',behavior:'instant'}));
        await page.screenshot({path:info.outputPath(name+'-'+width+'.png'),animations:'disabled'});
      }
    }
  }
});

test('keeps zero, incomplete sources and a full day estimate separate',async({page})=>{
  await mockDashboardApi(page);
  await page.clock.setFixedTime(new Date(A+'T12:00:00Z'));
  await page.route('**/api/nutrition/energy?*',route=>{
    const date=new URL(route.request().url()).searchParams.get('date');
    return route.fulfill({json:{ok:true,data:{
      date,provisional:date===A,status:'partial',totalCalories:null,activeCalories:0,
      restingCalories:date===B?null:760,localEstimate:date===A?2000:null,history:[]
    }}});
  });
  await page.goto('/#nutrition-trends');
  await openDaily(page);
  await expect(card(page).locator('strong')).toHaveText('≈ 2.000 kcal');
  await expect(card(page).locator('.readings b')).toHaveText(['0 kcal','2.000 kcal']);
  await expect(card(page)).not.toContainText('760 kcal');
  await choose(page,B);
  await expect(card(page)).toContainText('Nedostupno');
  await expect(card(page).locator('strong')).toHaveText('— kcal');
  await expect(card(page).getByRole('region',{name:'Procjena za cijeli dan'})).toHaveCount(0);
});

test('rapid date changes ignore late responses and preserve a real zero', async ({page}) => {
  // Deliver the old response even after cancellation, as with an already
  // resolved transport. The component must discard it before updating the UI.
  await page.addInitScript(() => {
    const fetch = window.fetch.bind(window);
    window.fetch = (url, init) => fetch(url, String(url).includes('/nutrition/energy?') ? {...init, signal:null} : init);
  });
  const state = await setup(page);
  const paused = gate();
  state.holds.set(B, paused);
  const delivered = page.waitForResponse(response => response.url().includes('/nutrition/energy?date=' + B));
  try {
    await choose(page, B);
    await expect.poll(() => state.calls.includes(B)).toBe(true);
    await choose(page, C);
    await expect(balance(page)).toHaveText(/ 2\.000 kcal$/);
  } finally { paused.open(); }
  await (await delivered).finished();
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  await expect(card(page).locator('strong')).toHaveText('0 kcal');
  await expect(card(page).locator('time')).toHaveAttribute('datetime',C);
  await page.getByRole('tab',{name:'Pregled',exact:true}).click();
  await page.getByRole('tab',{name:'Prehrana',exact:true}).click();
  await page.locator('.navigation-dock a[href="#nutrition-trends"]').click();
  await openDaily(page);
  await expect(balance(page)).toHaveText(/ 2\.000 kcal$/);
});

test('Dashboard refresh in Trends reloads the selected energy and rejects missing or mismatched data', async ({page}) => {
  const state = await setup(page);
  const refresh = page.getByRole('button', {name:'Osvježi podatke',exact:true});
  await choose(page, B);
  await expect(balance(page)).toHaveText(/ 300 kcal$/);
  state.totals.set(B, null);
  await refresh.click();
  await expect.poll(() => state.calls.filter(day => day === B).length).toBeGreaterThan(1);
  await expect(card(page)).toContainText('Nedostupno');
  await expect(balance(page)).toHaveText(/— kcal/);
  state.totals.set(B, 2000);
  state.responseDates.set(B, A);
  await refresh.click();
  await expect(card(page)).toContainText('Nedostupno');
  await expect(card(page).locator('strong')).toHaveText(/— kcal/);
  state.responseDates.delete(B);
  await refresh.click();
  await expect(balance(page)).toHaveText(/ 0 kcal$/);
  state.diaryDates.set(B, A);
  await refresh.click();
  await expect(page.locator('.nutrition [role=alert]')).toBeVisible();
  await expect(balance(page)).toHaveCount(0);
});

test('stock consumption ignores an earlier period after the dashboard date changes', async ({page})=>{
  await mockDashboardApi(page);
  await page.clock.setFixedTime(new Date(A+'T12:00:00Z'));
  await page.addInitScript(()=>{
    const fetch=window.fetch.bind(window);
    window.fetch=(url,init)=>fetch(url,String(url).includes('/inventory/consumption?')?{...init,signal:null}:init);
  });
  const externalReads:string[]=[];
  page.on('request',req=>{
    const path=new URL(req.url()).pathname;
    if(path==='/api/dashboard'||path==='/api/nutrition/energy')externalReads.push(path);
  });
  const held=gate();
  await page.route('**/api/nutrition/inventory/consumption?*',async route=>{
    const end=new URL(route.request().url()).searchParams.get('end');
    if(end===A)await held.wait;
    await route.fulfill({json:{ok:true,data:{start:'2026-10-01',end,items:[
      {foodId:end,name:'Namirnica '+end,quantity:'5',unit:'g',lastUsed:end},
    ]}}});
  });
  const sent=page.waitForRequest(req=>req.url().includes('/inventory/consumption?end='+A));
  const delivered=page.waitForResponse(res=>res.url().includes('/inventory/consumption?end='+A));
  try{
    await page.goto('/#nutrition-consumption');
    await sent;
    await expect(page.getByText('Učitavam potrošnju zaliha…')).toBeVisible();
    await choose(page,B);
    await expect(page.getByText('Namirnica '+B)).toBeVisible();
  }finally{held.open()}
  await (await delivered).finished();
  expect(externalReads).toEqual([]);
  await expect(page.getByText('Namirnica '+A)).toHaveCount(0);
  await expect(page.getByText('Namirnica '+B)).toBeVisible();
});

test('catalog summary stays under the pointer when initial data arrives', async({page})=>{
  await mockDashboardApi(page);
  await page.setViewportSize({width:390,height:844});
  await page.emulateMedia({reducedMotion:'reduce'});
  const held=gate();
  const waiting=page.waitForRequest(r=>new URL(r.url()).pathname==='/api/nutrition/foods');
  await page.route('**/api/nutrition/foods',async route=>{
    await held.wait;
    await route.fulfill({json:{ok:true,data:[]}});
  });
  const summary=page.locator('.catalog > summary');
  try{
    await page.goto('/#nutrition-catalog');
    await waiting;
    await expect(summary).toBeVisible();
    await summary.scrollIntoViewIfNeeded();
    const box=(await summary.boundingBox())!;
    const x=box.x+box.width/2,y=box.y+box.height/2;
    await page.mouse.move(x,y);
    await page.mouse.down();
    held.open();
    await expect(page.locator('.nutrition')).toHaveAttribute('aria-busy','false');
    await page.mouse.up();
    await expect(page.locator('details.catalog')).not.toHaveAttribute('open','');
    await expect(page.getByRole('searchbox',{name:'Pretraži katalog'})).toBeHidden();
  }finally{held.open()}
});

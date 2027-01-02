import {expect,test,type Page} from '@playwright/test';
import {isolatedTest} from './isolated-api';
import {mockDashboardApi} from './fixtures';
import {shift} from '../../frontend/src/lib/analyticsApi';
import {goalPercentage,goalGap,comparison,energySummary,expenditure,macroRows,percent} from '../../frontend/src/lib/energyBalance';
import {weekSummary} from '../../frontend/src/lib/energyWeek';
import type {Diary, Energy} from '../../frontend/src/lib/nutritionApi';

// Route mocks must own the responses even after our service worker takes control.
test.use({serviceWorkers:'block'});

function diary(date:string,kcal:string|null='2460') {
  const nutrients={kcal,protein:'119',carbs:'310',fat:'88',fiber:'38'};
  return {date,nutrients,comparableNutrients:nutrients,complete:false,entries:[],
    targets:{calories:'2300',protein:'160',carbs:'275',fat:'70',fiber:'30',calorieGoalMode:'garmin'},
    calorieGoalProvisional:true,goalParts:{restingCalories:1700,activeCalories:600,daysUsed:7}} as Diary;
}
function energy(date:string) {
  return {date,status:'available',provisional:true,workoutStatus:'available',activeCalories:600,
    restingCalories:1370,totalCalories:1970,localEstimate:2350,workouts:[
      {type:'running',name:'Jutarnje trčanje',activeCalories:320,calories:390},
      {type:'cycling',name:'Vožnja biciklom',activeCalories:80,calories:110},
    ]} as Energy;
}
test('daily model keeps both references, signs and unknowns distinct',()=>{
  const date='2026-03-30',day=diary(date),source=energy(date);
  for(const [kcal,delta,status] of [['550',-1420,'Energetski deficit'],['2500',530,'Energetski suficit'],['1970',0,'Energetska ravnoteža']] as const){
    const summary=energySummary(diary(date,kcal),source,'balance');
    expect(summary.status).toBe(status);
    expect(summary.rings[2].value).toBe(delta);
    expect(summary.rings[2].slices.map(s=>s.kcal)).toEqual([Math.min(+kcal,1970),Math.abs(delta)]);
  }
  expect(energySummary(diary(date,'2100'),source,'target').rings[2].value).toBe(-200);
  expect(energySummary(diary(date,'2100'),source,'balance').rings[2].value).toBe(130);
  const intake=energySummary(day,source,'target').rings[0];
  expect(intake.value).toBe(2460);
  expect(intake.slices.map(s=>s.kcal)).toEqual([476,1240,792]);
  expect(energySummary(diary(date,null),source,'target').rings[2].value).toBeNull();
  expect(energySummary(day,energy('2026-03-29'),'balance').rings[1].value).toBeNull();
  expect(comparison(0,0)).toEqual({delta:0,covered:0,difference:0});
  expect(percent(0,0)).toBeNull();
  expect(goalPercentage(percent(0,10))).toBe('0 %');
  expect(goalPercentage(percent(0.01,10))).toBe('< 1 %');
  expect(goalPercentage(percent(99.9,100))).toBe('< 100 %');
  expect(goalPercentage(percent(100,100))).toBe('100 %');
  expect(goalPercentage(percent(100.1,100))).toBe('> 100 %');
  expect(goalPercentage(percent(15,10),false,true)).toBe('≈ 150 %');
  expect(goalPercentage(percent(9.99,10),true)).toBe('≥ 99 %');
  expect(goalPercentage(percent(null,10))).toBe('—');
  expect(percent(1,null)).toBeNull();
  for(const n of [0,50,100,150,200,300]){
    day.nutrients.protein=String(n*1.6);
    expect(macroRows(day)[0].ratio).toBe(n);
  }
  day.nutrients.protein=null;
  expect(macroRows(day)[0].ratio).toBeNull();
});
test('only complete active workout calories can partition daily active energy',()=>{
  const source=energy('2026-10-25');
  expect(expenditure(source).slices.map(s=>s.kcal)).toEqual([1370,400,200]);
  for(const override of [{workouts:[]},{workoutStatus:'partial' as const},
    {workouts:[{...source.workouts![0],activeCalories:null}]},{workouts:[{...source.workouts![0],activeCalories:601}]}]){
    const spent=expenditure({...source,...override});
    expect(spent.total).toBe(1970);
    expect(spent.slices.map(s=>s.kcal)).toEqual([1370,600]);
  }
  expect(expenditure({...source,status:'unavailable'}).total).toBeNull();
  expect(expenditure({...source,provisional:false,totalCalories:1971}).total).toBe(1971);
  expect(expenditure({...source,activeCalories:null,restingCalories:null}).slices.map(s=>s.kcal)).toEqual([1970]);
});
test('calendar week crosses DST, skips unconfirmed balances and preserves zero',()=>{
  const end='2026-03-30';
  const days=Array.from({length:7},(_,i)=>diary(shift(end,i-6),null));
  const week=weekSummary([
    {...diary('2026-03-24','0'),complete:true},{...diary('2026-03-25'),recordedKcal:null,complete:true},
    ...days.slice(2,6),{...diary(end,'2800'),recordedKcal:'2460',complete:true}
  ],{...energy(end),history:[{date:'2026-03-24',totalCalories:10},{date:'2026-03-26',totalCalories:0}]},end);
  expect(week.points.map(d=>d.date.slice(-2))).toEqual(['24','25','26','27','28','29','30']);
  expect(week.points.map(d=>d.delta)).toEqual([-10,null,null,null,null,null,490]);
  expect(week.points.at(-1)?.balance).toBeNull();
  expect(week.cumulative).toBe(-10);
  expect(week.count).toBe(1);
  expect(week.intake).toBe(1230);
  expect(week.spent).toBe(660);
});
const query=(url:string,key='date')=>new URL(url).searchParams.get(key)!;
async function setup(page:Page){
  await mockDashboardApi(page);
  await page.route('**/api/nutrition/diary?**',r=>r.fulfill({json:{ok:true,data:diary(query(r.request().url()))}}));
  await page.route('**/api/nutrition/energy?**',r=>{
    const date=query(r.request().url());
    const history=[2120,2250,1980,null,2470,2090].map((totalCalories,i)=>({date:shift(date,i-6),totalCalories}));
    return r.fulfill({json:{ok:true,data:{...energy(date),history}}});
  });
  await page.route('**/api/nutrition/analytics?**',r=>{
    const start=query(r.request().url(),'start');
    const data=[1870,2550,2150,2040,2360,2280,2460].map((k,i)=>({...diary(shift(start,i),String(k)),complete:true}));
    return r.fulfill({json:{ok:true,data}});
  });
  await page.route('**/api/nutrition/trends/expenditure?**',r=>{
    const start=query(r.request().url(),'start');
    const history=[2120,2250,1980,null,2470,2090].map((totalCalories,i)=>({date:shift(start,i),totalCalories}));
    return r.fulfill({json:{ok:true,data:{status:'available',history}}});
  });
}
test('daily ring follows intake relative to the target, independent of expenditure',async({page},info)=>{
  await setup(page);
  await page.setViewportSize({width:862,height:1261});
  let intake:string|null='2141';
  await page.route('**/api/nutrition/diary?**',r=>{
    const data=diary(query(r.request().url()),intake);
    data.targets.calories='2442';
    data.goalParts={restingCalories:1842,activeCalories:600,daysUsed:7};
    return r.fulfill({json:{ok:true,data}});
  });
  await page.goto('/#nutrition-overview');
  const ring=page.locator('.energy-center .ring').last();
  await expect(ring.locator('.title')).toHaveText('Deficit');
  await expect(ring.locator('.legend')).toContainText('Deficit');
  await expect(ring.locator('strong')).toHaveText('−301');
  await page.screenshot({path:info.outputPath('deficit-862.png')});
  await ring.getByRole('button',{name:/Deficit/}).click();
  await expect(page.getByRole('dialog',{name:'Detalji energije'}).getByRole('heading')).toHaveText('Deficit');
  await page.keyboard.press('Escape');
  for(const [kcal,title,value] of [['2500','Suficit','+58'],['2442','Na cilju','0'],[null,'Razlika','—']] as const){
    intake=kcal;
    await page.getByRole('button',{name:'Osvježi prehranu',exact:true}).click();
    await expect(ring.locator('.title')).toHaveText(title);
    await expect(ring.locator('strong')).toHaveText(value);
  }
});

test('all widths, segment tooltip and dialog, daily goal only, no weekly report and remount',async({page},info)=>{
  await setup(page);
  const calls:string[]=[];
  page.on('request',req=>{const p=new URL(req.url()).pathname;if(p.startsWith('/api/nutrition/'))calls.push(p)});
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.goto('/#nutrition-overview');
  const rings=page.locator('.donut'),week=page.locator('.energy-week');
  await expect(rings.locator('strong')).toHaveText(['2.460','2.300','+160']);
  await expect(page.locator('.energy-center .basis dd')).toHaveText(['1.700 kcal','600 kcal','2.300 kcal']);
  await expect(week).toHaveCount(0);
  expect(calls.filter(s=>s.includes('analytics')||s.includes('expenditure'))).toEqual([]);
  const old=calls.length;
  for(const width of [390,1440]){
    await page.setViewportSize({width,height:width===390?844:1080});
    await page.locator('.energy-center').evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
    await page.screenshot({path:info.outputPath('cilj-'+width+'.png')});
  }
  const box=await rings.last().boundingBox();
  await page.mouse.move(box!.x+box!.width*.5,box!.y+box!.height*.94);
  await expect(page.getByRole('tooltip')).toContainText('Pokriveno');
  await page.mouse.click(box!.x+box!.width*.5,box!.y+box!.height*.94);
  await expect(page.locator('dialog[open] .chosen')).toContainText('Pokriveno');
  await page.keyboard.press('Escape');
  await rings.first().press('Enter');
  const dialog=page.getByRole('dialog',{name:'Detalji energije'});
  await expect(dialog).toContainText('2.508 kcal');
  await expect(dialog).toContainText('119 g');
  await dialog.getByRole('button',{name:'Zatvori'}).click();
  await expect(page.getByRole('button',{name:/^(Energetska bilanca|Prehrambeni cilj)$/})).toHaveCount(0);
  await expect(page.locator('.energy-center .result')).toContainText('Iznad prehrambenog cilja');
  await expect(rings.locator('strong')).toHaveText(['2.460','2.300','+160']);
  expect(calls.length).toBe(old);
  await expect(week).toHaveCount(0);
  for(const width of [320,360,390,430,768,862,1024,1440,1920]){
    await page.setViewportSize({width,height:width<600?844:1080});
    await page.locator('.energy-center').evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
    for(const node of [page.locator('.nutrition-day-summary')]){
      expect(await node.evaluate(el=>el.scrollWidth-el.clientWidth),String(width)).toBeLessThan(2);
    }
    for(const ring of await rings.all()){
      const [w,h,number]=await ring.evaluate(el=>[el.clientWidth,el.clientHeight,el.querySelector('strong')!.getBoundingClientRect().width]);
      expect(w).toBeGreaterThanOrEqual(44);expect(h).toBeGreaterThanOrEqual(44);expect(number).toBeLessThan(.78*w);
    }
    if([320,390,768,862,1440].includes(width)){
      await page.screenshot({path:info.outputPath('cilj-tjedan-'+width+'.png')});
      await page.locator('.macro.protein').evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
      await page.screenshot({path:info.outputPath('makro-'+width+'.png')});
    }
  }
  await page.getByRole('tab',{name:'Vitamini i minerali'}).click();
  await expect(week).toBeHidden();
  await page.getByRole('tab',{name:'Energija',exact:true}).click();
  await expect(week).toHaveCount(0);
  await page.reload();
  await expect(page.locator('.donut')).toHaveCount(3);
  await expect(week).toHaveCount(0);
});

test('confirmed today counts for the goal while Garmin balance uses only finished days',async({page},info)=>{
  await setup(page);
  await page.setViewportSize({width:390,height:844});
  await page.route('**/api/nutrition/diary?**',r=>r.fulfill({json:{ok:true,data:{
    ...diary(query(r.request().url()),'2678'),complete:true,targets:{calories:'2995',calorieGoalMode:'garmin'},
    goalParts:{restingCalories:2100,activeCalories:895,daysUsed:7}
  }}}));
  await page.route('**/api/nutrition/analytics?**',r=>{
    const start=query(r.request().url(),'start');
    const data=[3400,3400,3400,3400,3400,3345,2678].map((k,i)=>({
      ...diary(shift(start,i),String(k)),complete:true,targets:{calories:i===6?'2995':i===5?'2982':'2985'}
    }));
    return r.fulfill({json:{ok:true,data}});
  });
  await page.route('**/api/nutrition/energy?**',r=>{
    const date=query(r.request().url());
    const history=[3000,3000,3000,3000,3000,2904].map((totalCalories,i)=>({date:shift(date,i-6),totalCalories}));
    return r.fulfill({json:{ok:true,data:{...energy(date),totalCalories:2600,activeCalories:1230,history}}});
  });
  await page.goto('/#nutrition-trends');
  const results=page.locator('.energy-results');
  await expect(page.locator('.energy-week b')).toHaveText(['3.289 kcal','2.986 kcal','2.929 kcal']);
  const current=page.getByRole('region',{name:'Današnji unos i cilj'});
  await expect(current).toContainText('Dnevnik potvrđen');
  await expect(current).toContainText('317 kcal ispod cilja');
  await expect(current).toContainText('2.100 kcal mirovanja + 895 aktivnih kcal');
  await expect(current).toContainText('Garmin dosad · 2.600 kcal');
  await expect(results).toContainText('303 kcal iznad cilja dnevno');
  await expect(results).toContainText('7 / 7 dana · uključujući danas');
  await expect(results).toContainText('407 kcal više od potrošnje dnevno');
  await expect(results).not.toContainText('bez današnjeg dana');
  await expect(results).toContainText('6 / 7 dana');
  await expect(results.locator('.balance-math b')).toBeHidden();
  await page.locator('.composition').evaluate(node=>node.scrollIntoView({block:'start',behavior:'instant'}));
  await page.screenshot({path:info.outputPath('comparison.png')});
  await results.locator('summary').click();
  await expect(results.locator('.balance-math')).toContainText('Uneseno 20.345 kcal − potrošeno 17.904 kcal');
  await expect(results.locator('.balance-math')).toContainText('+2.441 kcal ÷ 6 ≈ +407 kcal dnevno');
  await page.getByRole('button',{name:/^Potvrđeni do jučer/}).click();
  await expect(current).toHaveCount(0);
  await expect(results).toContainText('406 kcal iznad cilja dnevno');
  await expect(results).toContainText('6 / 6 dana');
  await expect(results).not.toContainText('uključujući danas');
  await expect(results.locator('.balance-math b')).toHaveText('+2.441 kcal');
});

test('one weekly trend combines the selected dates, calories, goals and balances, without extra reads',async({page},info)=>{
  await setup(page);
  const reads:string[]=[];
  page.on('request',req=>{
    const url=new URL(req.url());
    if(['/api/nutrition/analytics','/api/nutrition/trends/expenditure'].includes(url.pathname))reads.push(url.pathname);
  });
  await page.goto('/#nutrition-overview');
  await expect(page.locator('.donut')).toHaveCount(3);
  const go=(id:string)=>page.locator('.navigation-dock a[href="#nutrition-'+id+'"]').click();
  await go('trends');
  const stats=page.locator('.energy-week');
  const graph=page.locator('#nutrition-energy-chart');
  const table=page.locator('details[data-chart-inspector-for="nutrition-energy-chart"]');
  await expect(stats).toHaveCount(1);
  await expect(page.locator('.energy-results')).toContainText('5 / 7 dana');
  await expect(stats.locator('b')).toHaveText(['2.244 kcal','2.300 kcal','2.147 kcal']);
  await expect(page.locator('.balance-math b')).toHaveText('+300 kcal');
  await expect(graph.locator('canvas').first()).toBeVisible();
  await expect(graph).toHaveAttribute('aria-label',/Cilj: 2\.300 kcal/);
  await table.locator('summary').click();
  const rows=table.locator('tbody tr');
  await expect(rows).toHaveCount(7);
  await expect(rows.nth(3)).toContainText('nema podatka');
  await expect(rows.last()).toContainText('+490 kcal');
  await expect(rows.last()).toContainText('Danas · dosad');
  await expect(rows.first()).toContainText('Potvrđeno');
  await expect(table.getByRole('columnheader',{name:'Bilanca'})).toBeVisible();
  await table.locator('summary').click();
  await table.locator('summary').click();
  for(const width of [320,390,862,1366]){
    await page.setViewportSize({width,height:width<600?844:1080});
    await stats.evaluate(el=>el.scrollIntoView({block:'start',behavior:'instant'}));
    await expect.poll(()=>page.locator('#app-content,.nutrition .panel,.energy-week,.weekly .chart-data-table-wrap').evaluateAll(nodes=>
      nodes.filter(node=>node.scrollWidth>node.clientWidth+1).length)).toBe(0);
    await page.screenshot({path:info.outputPath('trend-'+width+'.png')});
    if(width<=390){
      await table.locator('summary').evaluate(el=>el.scrollIntoView({block:'start',behavior:'instant'}));
      await page.screenshot({path:info.outputPath('tjedan-'+width+'.png')});
    }
  }
  expect(reads).toEqual(['/api/nutrition/analytics']);
  const csv=page.waitForEvent('download');
  await table.getByRole('button',{name:'Preuzmi CSV'}).click();
  const file=await (await csv).path();
  const {readFile}=await import('node:fs/promises');
  const content=await readFile(file!,'utf8');
  expect(content).toContain('"Cilj";"Bilanca";"Dnevnik"');
  expect(content).toContain('"+490 kcal";"Danas · dosad"');
  await page.locator('.periods').getByRole('button',{name:'1 mjesec'}).click();
  await expect(page.getByRole('heading',{name:'Unos i potrošnja · 1 mjesec'})).toBeVisible();
  await expect(stats).toHaveCount(1);
  await expect(table.getByRole('columnheader',{name:'Bilanca'})).toHaveCount(0);
  await page.locator('.periods').getByRole('button',{name:'7 dana'}).click();
  await expect(page.locator('.energy-results')).toContainText('5 / 7 dana');
  await go('overview');
  await expect(page.locator('.donut')).toHaveCount(3);
  await expect(stats).toHaveCount(0);
  await expect(graph).toHaveCount(0);
});

test('date changes ignore late responses, warm dates and forced refresh keep their own values',async({page})=>{
  await setup(page);
  const old='2024-06-03',next='2024-06-04';
  let release!:()=>void;
  const delayed=new Promise<void>(resolve=>{release=resolve});
  let failed=false,reads=0;
  await page.route('**/api/nutrition/energy?**',async r=>{
    const url=r.request().url(),day=query(url);
    if(day===old)await delayed;
    if(day===next)reads++;
    if(failed)return r.abort();
    return r.fulfill({json:{ok:true,data:{...energy(day),activeCalories:day===old?30:query(url,'force')?900:day==='2024-06-05'?700:500}}});
  });
  await page.goto('/#nutrition-overview');
  await expect(page.locator('.energy-center .context')).toContainText('Aktivno · 500 kcal');
  await expect(page.locator('.energy-center .basis dd').nth(1)).toHaveText('600 kcal');
  const select=async(day:string)=>{
    const date=page.locator('#date');
    await date.fill(day);await date.dispatchEvent('change');
  };
  const pending=page.waitForRequest(r=>r.url().includes('/energy?date='+old));
  await select(old);await pending;
  await select(next);
  const shown=page.locator('.energy-center .context');
  await expect(shown).toContainText('Aktivno · 500 kcal');
  release();
  await select('2024-06-05');await expect(shown).toContainText('Aktivno · 700 kcal');
  await select(next);await expect(shown).toContainText('Aktivno · 500 kcal');
  expect(reads).toBe(1);
  const refresh=page.getByRole('button',{name:'Osvježi prehranu',exact:true});
  await refresh.click();
  await expect(shown).toContainText('Aktivno · 900 kcal');
  failed=true;
  await refresh.click();
  await expect(shown).not.toContainText('Aktivno ·');
  await expect(page.locator('.donut strong').nth(1)).toHaveText('2.300');
  await expect(page.locator('.donut strong').first()).toHaveText('2.460');
  failed=false;
  await refresh.click();
  await expect(shown).toContainText('Aktivno · 900 kcal');
});
isolatedTest('real API and energy rings agree after logging, editing, reversing and changing the week',async({page,request})=>{
  await mockDashboardApi(page);
  await page.route('**/api/nutrition/energy?**',r=>r.fulfill({json:{ok:true,data:energy(query(r.request().url()))}}));
  await page.route('**/api/nutrition/trends/expenditure?**',r=>r.fulfill({json:{ok:true,data:{status:'available',history:[]}}}));
  const day='2022-10-25';
  const post=async(path:string,data?:object)=>{
    const response=await request.post('/api/nutrition'+path,{data,headers:{'Idempotency-Key':crypto.randomUUID()}});
    expect(response.ok(),await response.text()).toBe(true);
    return (await response.json()).data;
  };
  const food=await post('/foods',{name:'Energy sample '+crypto.randomUUID(),source:'QA',nutrients:{kcal:320,protein:24,carbs:10,fat:20}});
  await page.goto('/#nutrition-overview');
  const date=page.locator('#date');
  const select=async(d:string)=>{await date.fill(d);await date.dispatchEvent('change')};
  await select(day);
  const center=page.locator('.donut strong').first();
  await expect(center).toHaveText('—');
  const table=page.locator('details[data-chart-inspector-for="nutrition-energy-chart"]');
  const history=table.locator('tbody tr');
  const go=(id:string)=>page.locator('.navigation-dock a[href="#nutrition-'+id+'"]').click();
  async function check(value:string|null){
    const d=(await (await request.get('/api/nutrition/diary?date='+day)).json()).data;
    expect(d.nutrients.kcal).toBe(value);
    await page.getByRole('button',{name:'Osvježi prehranu'}).click();
    await expect(center).toHaveText(value??'—');
    await go('trends');
    await table.locator('summary').click();
    await expect(history.last().locator('td').first()).toHaveText(day);
    await expect(history.last().locator('td').nth(1)).toHaveText(value?value+' kcal':'nema podatka');
    await go('overview');
    await expect(center).toHaveText(value??'—');
    return d.entries[0];
  }
  await post('/diary/entries',{meal:'breakfast',kind:'food',date:day,sourceId:food.id,quantity:100,consumeInventory:false});
  const entry=await check('320');
  await post('/diary/entries/'+entry.id+'/quantity',{quantity:200});
  const updated=await check('640');
  await post('/operations/'+updated.operation_id+'/reverse');
  await check(null);
  await select('2022-10-26');
  await go('trends');
  await table.locator('summary').click();
  await expect(history.first().locator('td').first()).toHaveText('2022-10-20');
});
test('touch access and over-scale macros remain readable on mobile',{tag:'@touch'},async({browser,browserName},info)=>{
  const page=await browser.newPage({viewport:{width:360,height:800},hasTouch:true,serviceWorkers:'block',baseURL:info.project.use.baseURL as string});
  try{
    await setup(page);
    await page.route('**/api/nutrition/diary?**',r=>{
      const data=diary(query(r.request().url()));
      data.nutrients.protein='480';
      return r.fulfill({json:{ok:true,data}});
    });
    await page.goto('/#nutrition-overview');
    const card=page.locator('.nutrition-day-summary');
    await expect(card.locator('.protein')).toContainText('300 % cilja');
    await expect(card.locator('.protein')).toContainText('320 g iznad cilja');
    const button=card.locator('.donut').first();
    await button.scrollIntoViewIfNeeded();
    const box=(await button.boundingBox())!;
    await page.touchscreen.tap(box.x+box.width*.5,box.y+box.height*.94);
    const dialog=page.getByRole('dialog',{name:'Detalji energije'});
    await expect(dialog.locator('.chosen')).toBeVisible();
    await page.screenshot({path:info.outputPath('detalji-'+browserName+'.png')});
    await dialog.getByRole('button',{name:'Zatvori'}).tap();
    await expect(dialog).toBeHidden();
  }finally{await page.close()}
});

test('daily gaps subtract exact amounts before rounding and distinguish partial or missing intake',()=>{
  expect(goalGap(170.7,302.8,'g')).toBe('132 g do cilja');
  expect(goalGap(80.1,56.55,'g')).toBe('24 g iznad cilja');
  expect(goalGap(1683.1,2000,'kcal')).toBe('317 kcal do cilja');
  expect(goalGap(999.99,1000,'kcal')).toBe('<1 kcal do cilja');
  expect(goalGap(1,1,'g')).toBe('Na cilju');
  expect(goalGap(null,30,'g')).toBe('Nema podatka');
  expect(goalGap(0,30,'g')).toBe('30 g do cilja');
  expect(goalGap(2,null,'g')).toBe('Bez cilja');
  expect(goalGap(12.9,30,'g',true)).toBe('Još najviše 18 g');
  expect(goalGap(34.1,30,'g',true)).toBe('Najmanje 4 g iznad cilja');
});

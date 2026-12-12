import {expect,test,type Page} from '@playwright/test';
import {mockDashboardApi} from './fixtures';
import {shift} from '../../frontend/src/lib/analyticsApi';
import {comparison,energySummary,expenditure,macroRows,percent} from '../../frontend/src/lib/energyBalance';
import {weekSummary} from '../../frontend/src/lib/energyWeek';
import type {Diary, Energy} from '../../frontend/src/lib/nutritionApi';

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
  expect(expenditure({...source,activeCalories:null,restingCalories:null}).slices.map(s=>s.kcal)).toEqual([1970]);
});
test('calendar week crosses DST, skips unconfirmed balances and preserves zero',()=>{
  const end='2026-03-30';
  const week=weekSummary(diary(end),energy(end),end,{failed:false,
    days:[{...diary('2026-03-24','0'),complete:true},{...diary('2026-03-25'),recordedKcal:null,complete:true}],
    history:[{date:'2026-03-24',totalCalories:10},{date:'2026-03-26',totalCalories:0}]});
  expect(week.days.map(d=>d.date.slice(-2))).toEqual(['24','25','26','27','28','29','30']);
  expect(week.days.map(d=>d.balance)).toEqual([-10,null,null,null,null,null,490]);
  expect(week.cumulative).toBe(-10);
  expect(week.count).toBe(1);
  expect(week.intake).toBe(1230);
  expect(week.spent).toBe(660);
});
const query=(url:string,key='date')=>new URL(url).searchParams.get(key)!;
async function setup(page:Page){
  await mockDashboardApi(page);
  await page.route('**/api/nutrition/diary?**',r=>r.fulfill({json:{ok:true,data:diary(query(r.request().url()))}}));
  await page.route('**/api/nutrition/energy?**',r=>r.fulfill({json:{ok:true,data:energy(query(r.request().url()))}}));
  await page.route('**/api/nutrition/analytics?**',r=>{
    const start=query(r.request().url(),'start');
    const data=[1870,2550,2150,2040,2360,2280].map((k,i)=>({...diary(shift(start,i),String(k)),complete:true}));
    return r.fulfill({json:{ok:true,data}});
  });
  await page.route('**/api/nutrition/trends/expenditure?**',r=>{
    const start=query(r.request().url(),'start');
    const history=[2120,2250,1980,null,2470,2090].map((totalCalories,i)=>({date:shift(start,i),totalCalories}));
    return r.fulfill({json:{ok:true,data:{status:'available',history}}});
  });
}
test('all widths, segment tooltip and dialog, two modes, lazy week and remount',async({page},info)=>{
  await setup(page);
  const calls:string[]=[];
  page.on('request',req=>{const p=new URL(req.url()).pathname;if(p.startsWith('/api/nutrition/'))calls.push(p)});
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.goto('/#nutrition-overview');
  const rings=page.locator('.donut'),week=page.locator('.energy-week');
  await expect(rings.locator('strong')).toHaveText(['2.460','2.300','+160']);
  await expect(page.locator('.context')).toContainText('600');
  await expect(week.locator('table')).toHaveCount(0);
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
  await page.getByRole('button',{name:'Energetska bilanca'}).click();
  await expect(rings.locator('strong')).toHaveText(['2.460','1.970','+490']);
  await expect(page.locator('.context')).toContainText('2.350 kcal');
  expect(calls.length).toBe(old);
  await week.locator('summary').click();
  await expect(week.locator('tbody tr')).toHaveCount(7);
  await expect(week.locator('tbody tr').nth(3)).toContainText('—');
  expect(calls.slice(old).sort()).toEqual(['/api/nutrition/analytics','/api/nutrition/trends/expenditure']);
  await week.locator('summary').click();
  await week.locator('summary').click();
  await expect(week.locator('table')).toBeVisible();
  expect(calls.length).toBe(old+2);
  for(const width of [320,360,390,430,768,1024,1440,1920]){
    await page.setViewportSize({width,height:width<600?844:1080});
    await page.locator('.energy-center').evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
    for(const node of [week,page.locator('.nutrition-day-summary')]){
      expect(await node.evaluate(el=>el.scrollWidth-el.clientWidth),String(width)).toBeLessThan(2);
    }
    for(const ring of await rings.all()){
      const [w,h,number]=await ring.evaluate(el=>[el.clientWidth,el.clientHeight,el.querySelector('strong')!.getBoundingClientRect().width]);
      expect(w).toBeGreaterThanOrEqual(44);expect(h).toBeGreaterThanOrEqual(44);expect(number).toBeLessThan(.78*w);
    }
    if([320,390,768,1440].includes(width)){
      await page.screenshot({path:info.outputPath('bilanca-'+width+'.png')});
      await week.locator('table').evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
      await page.screenshot({path:info.outputPath('trend-'+width+'.png')});
      await page.locator('.macro.protein').evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
      await page.screenshot({path:info.outputPath('makro-'+width+'.png')});
    }
  }
  await page.getByRole('tab',{name:'Vitamini i minerali'}).click();
  await expect(week).toBeHidden();
  await page.getByRole('tab',{name:'Energija',exact:true}).click();
  await expect(week.locator('table')).toBeVisible();
  await page.reload();
  await expect(page.locator('.donut')).toHaveCount(3);
  await expect(week.locator('table')).toHaveCount(0);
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
    return r.fulfill({json:{ok:true,data:{...energy(day),activeCalories:day===old?30:query(url,'force')?900:500}}});
  });
  await page.goto('/#nutrition-overview');
  await page.getByRole('button',{name:'Energetska bilanca'}).click();
  const select=async(day:string)=>{
    const date=page.locator('#date');
    await date.fill(day);await date.dispatchEvent('change');
  };
  const pending=page.waitForRequest(r=>r.url().includes('/energy?date='+old));
  await select(old);await pending;
  await select(next);
  const shown=page.locator('.donut strong').nth(1);
  await expect(shown).toHaveText('1.870');
  release();
  await select('2024-06-05');await expect(shown).toHaveText('1.870');
  await select(next);await expect(shown).toHaveText('1.870');
  expect(reads).toBe(1);
  const refresh=page.getByRole('button',{name:'Osvježi prehranu',exact:true});
  await refresh.click();
  await expect(shown).toHaveText('2.270');
  failed=true;
  await refresh.click();
  await expect(shown).toHaveText('—');
  await expect(page.locator('.donut strong').first()).toHaveText('2.460');
  failed=false;
  await refresh.click();
  await expect(shown).toHaveText('2.270');
});
test('real API and energy rings agree after logging, editing, reversing and changing the week',async({page,request})=>{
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
  await page.locator('.energy-week summary').click();
  const history=page.locator('.energy-week tbody tr');
  await expect(history.last().locator('time')).toHaveAttribute('datetime',day);
  async function check(value:string|null){
    const d=(await (await request.get('/api/nutrition/diary?date='+day)).json()).data;
    expect(d.nutrients.kcal).toBe(value);
    await page.getByRole('button',{name:'Osvježi prehranu'}).click();
    await expect(center).toHaveText(value??'—');
    await expect(history.last().locator('td').first()).toHaveText(value??'—');
    return d.entries[0];
  }
  await post('/diary/entries',{meal:'breakfast',kind:'food',date:day,sourceId:food.id,quantity:100,consumeInventory:false});
  const entry=await check('320');
  await post('/diary/entries/'+entry.id+'/quantity',{quantity:200});
  const updated=await check('640');
  await post('/operations/'+updated.operation_id+'/reverse');
  await check(null);
  await select('2022-10-26');
  await expect(history.first().locator('time')).toHaveAttribute('datetime','2022-10-20');
});
test('touch access and over-scale macros remain readable on mobile',{tag:'@touch'},async({browser,browserName},info)=>{
  const page=await browser.newPage({viewport:{width:360,height:800},hasTouch:true,baseURL:info.project.use.baseURL as string});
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

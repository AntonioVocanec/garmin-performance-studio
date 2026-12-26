import {test, expect, type Page} from '@playwright/test';
import {mockDashboardApi, dashboardPayload} from './fixtures';

test.use({serviceWorkers:'block'});
const day='2026-12-24';
const completed={ok:true,enabled:true,pending:false,running:false,state:'received',completedCycles:1,registered:21};
async function setup(page:Page){
  await page.clock.setFixedTime(new Date(day+'T11:00:00Z'));
  await page.route('**/api/**',r=>r.fulfill({status:404,json:{ok:false}}));
  await mockDashboardApi(page);
}
async function selectDate(page:Page){
  await page.locator('#date').evaluate((el:HTMLInputElement)=>{
    el.value='2026-12-23';
    el.dispatchEvent(new Event('change',{bubbles:true}));
  });
}

test('training summary does not read a profile before opening one of its four tools', async({page})=>{
  await setup(page);
  const profiles:string[]=[], refreshes:string[]=[];
  page.on('request',req=>{
    const url=new URL(req.url());
    if(url.pathname==='/api/garmin-profile')profiles.push(url.searchParams.get('date')!);
    // The global status card only reads local diagnostics; it never admits work.
    if(url.pathname==='/api/source-refresh' && !(req.method()==='GET'&&url.searchParams.get('progress')==='true'))refreshes.push(req.method());
  });
  await page.goto('/#training-load');
  await expect(page.locator('#dashboard-view-performance')).toHaveAttribute('data-rendered-date',day);
  await expect(page.locator('#startup-status')).toHaveCount(0);
  expect(profiles).toEqual([]);
  for(const [id,selector,text] of [
    ['gear-overview','#gear-active-list','Daily trainer'],
    ['training-trends','#personal-records-grid','Najbrži 1 km'],
    ['running-economy','#running-economy-root .measure strong','211'],
    ['ecg-exams','#ecg-heart-rate','58 bpm'],
  ]){
    await page.evaluate(id=>{location.hash=id},id);
    await expect(page.locator(selector)).toBeVisible();
    await expect(page.locator(selector)).toContainText(text);
    expect(profiles).toEqual([day]);
  }
  await selectDate(page);
  await expect.poll(()=>profiles).toEqual([day,'2026-12-23']);
  expect(refreshes).toEqual([]);
});

for(const lab of [true,false])test('date switch cancels outstanding '+(lab?'Lab warm read':'skin read from another view'),async({page})=>{
  await setup(page);
  const path=lab?'/api/dashboard':'/api/skin-temperature';
  await page.addInitScript(path=>{
    const send=window.fetch;
    window.fetch=(url,init)=>{
      if(String(url).startsWith(path+'?'))init?.signal?.addEventListener('abort',()=>{
        document.body.dataset.previousDayCancelled='yes';
      },{once:true});
      return send(url,init);
    };
  },path);
  let release!:()=>void;
  const gate=new Promise<void>(r=>release=r);
  let held=false;
  await page.route('**'+path+'?**',async r=>{
    held=true;
    await gate;
    await r.fallback().catch(()=>{});
  });
  try {
    await page.goto(lab?'/#blood-labs':'/#overview-today');
    await expect.poll(()=>held).toBe(true);
    await expect(page.locator('#startup-status')).toHaveCount(0);
    if(!lab)await page.locator('#dashboard-tab-performance').click();
    await selectDate(page);
    await expect(page.locator('body')).toHaveAttribute('data-previous-day-cancelled','yes');
  } finally {release()}
});

test('same-day refresh preserves the calendar until a training value changes',async({page})=>{
  await setup(page);
  let version=0;
  await page.route('**/api/source-refresh',r=>r.fulfill({json:completed}));
  await page.route('**/api/dashboard?**',r=>{
    const data=dashboardPayload(day);
    data.normalized.training.trainingPatterns.dailyRunCalendar[0].count=version===2?3:1;
    data.normalized.training.trainingLoad7d=200+version;
    return r.fulfill({json:data});
  });
  await page.goto('/#training-load');
  await expect(page.locator('#startup-status')).toHaveCount(0);
  const first=page.locator('#training-calendar .calendar-day').first();
  const original=await first.elementHandle();
  for(version=1;version<=2;version++){
    await page.locator('#refresh').evaluate((el:HTMLButtonElement)=>el.click());
    await expect(page.locator('#load-7')).toContainText(String(200+version));
    expect(await original.evaluate(el=>el.isConnected)).toBe(version===1);
  }
  await expect(first).toHaveAttribute('aria-label',/3 trčanja/);
});

async function nutrition(page:Page){
  const paths:string[]=[];
  await page.route('**/api/nutrition/**',r=>{
    const {pathname}=new URL(r.request().url());
    const key=pathname.split('/').pop()!;
    paths.push(key);
    const nutrients={kcal:'401',protein:'28',carbs:'70',fat:'13',fiber:'5'};
    const data=key==='diary'?{date:day,complete:false,entries:[],nutrients,comparableNutrients:nutrients,
      targets:{calories:2000,calorieGoalMode:'garmin'}}:key==='energy'?{date:day,source:'Garmin test',
      status:'available',workoutStatus:'available',totalCalories:2200,activeCalories:400,
      restingCalories:1800,history:[],workouts:[]}:key==='profile'?{version:1}:[];
    return r.fulfill({json:{ok:true,data}});
  });
  await page.goto('/#nutrition-overview');
  await expect(page.locator('#startup-status')).toHaveCount(0);
  await expect.poll(()=>paths.length).toBe(3);
  return paths;
}
test('completion after leaving diary skips unrelated stock reads and revalidates the day',async({page})=>{
  await setup(page);
  let release!:()=>void, posts=0;
  const pending=new Promise<void>(r=>release=r);
  await page.route('**/api/source-refresh',async r=>{
    posts++;
    await pending;
    await r.fulfill({json:completed});
  });
  const paths=await nutrition(page);
  try{
    await page.getByRole('button',{name:'Osvježi prehranu',exact:true}).click();
    await expect.poll(()=>posts).toBe(1);
    await page.evaluate(()=>{location.hash='nutrition-catalog'});
    await expect.poll(()=>paths.length).toBe(5);
  }finally{release()}
  await page.waitForFunction(()=>localStorage.getItem('nutrition-daily-change-v1')?.includes('source:'));
  await page.evaluate(()=>{location.hash='nutrition-overview'});
  await expect.poll(()=>paths.slice(5).sort()).toEqual(['diary','energy']);
  expect(paths.slice(3,5).sort()).toEqual(['foods','inventory']);
  expect(posts).toBe(1);
});

test('a completed source cycle revalidates only the daily reads in the second tab',async({page,context})=>{
  const peer=await context.newPage();
  try{
    await setup(peer);
    const paths=await nutrition(peer);
    await setup(page);
    let posts=0;
    await page.route('**/api/source-refresh',r=>{
      posts++;
      return r.fulfill({json:completed});
    });
    await page.goto('/#overview-today');
    await expect(page.locator('#startup-status')).toHaveCount(0);
    await page.locator('#refresh').click();
    await page.waitForFunction(()=>localStorage.getItem('nutrition-daily-change-v1')?.includes('source:'));
    await peer.bringToFront();
    await expect.poll(()=>paths.slice(3).sort()).toEqual(['diary','energy']);
    expect(posts).toBe(1);
  }finally{await peer.close()}
});

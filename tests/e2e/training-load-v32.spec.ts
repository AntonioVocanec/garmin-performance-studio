import {test,expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

test.use({serviceWorkers:'block',reducedMotion:'reduce',hasTouch:true});
const day='2026-10-28';
const shift=(date:string,n:number)=>new Date(Date.parse(date)+n*86400000).toISOString().slice(0,10);

for(const width of [320,1366])test('V3.2 one weekly plan and dated totals '+width,async({page})=>{
  await page.setViewportSize({width,height:844});
  await page.clock.setFixedTime(new Date(day+'T11:00:00Z'));
  await page.route('**/api/**',route=>route.abort());
  await mockDashboardApi(page);
  await page.route('**/api/analytics/training-log?*',async route=>{
    const date=new URL(route.request().url()).searchParams.get('day')!;
    const coverage=Object.fromEntries(Array.from({length:365},(_,i)=>[shift(date,-i),true]));
    await route.fulfill({json:{ok:true,date,coverage,activities:[],history:[]}});
  });
  await page.route('**/api/analytics/overview-week?*',async route=>{
    const start=new URL(route.request().url()).searchParams.get('start')!;
    const days=Array.from({length:7},(_,i)=>({
      date:shift(start,i),activities:[],planCoverage:'complete',
      plans:[0,3,5].includes(i)?[{id:'p'+i,allDay:true,title:'Easy '+i,distanceKm:6,description:'Plan '+i,
        link:{state:i===0?'matched':'none',activityId:i===0?'123':null}}]:[]
    }));
    await route.fulfill({json:{ok:true,start,today:day,days,totals:{actualKm:6.25,plannedKm:18,remainingKm:12}}});
  });
  await page.goto('/#training-load');
  const box=page.locator('#ps-summary .ps-schedule');
  await expect(box.locator('dd')).toHaveText(['18,00 km','6,25 km','12,00 km']);
  await expect(box.locator('[data-plan-key]')).toHaveCount(1);
  await expect(box.locator('a.ps-row')).toHaveAttribute('data-plan-key','p3');
  expect(await box.evaluate(e=>e.scrollWidth-e.clientWidth)).toBeLessThanOrEqual(1);
  const next=box.locator('a.ps-row');
  if(width===320){
    const scroller=page.locator('#app-content');
    await scroller.hover({position:{x:140,y:330}});
    for(let i=0;i<8;i++){
      const rect=await next.boundingBox();
      if(rect && rect.y>70 && rect.y+rect.height<690)break;
      const before=await scroller.evaluate(el=>el.scrollTop);
      await page.mouse.wheel(0,240);
      await expect.poll(()=>scroller.evaluate(el=>el.scrollTop)).toBeGreaterThan(before);
    }
    await next.tap();
  }else await next.click();
  await expect(page.locator('#ps-agenda details[open][data-plan-key=p3]')).toBeVisible();
  await expect(page.locator('#ps-agenda details')).toHaveCount(3);
  await page.goto('/#training-load');
  await page.locator('#ps-prev').click();
  await expect(box.locator('dd')).toHaveText(['18,00 km','0,00 km']);
  await page.locator('#ps-summary a[href="#performance-trends"]').click();
  await expect(page.locator('#performance-trends')).toBeVisible();
});

test('V3.2 history links to a single editor and still archives one run',async({page})=>{
  await page.clock.setFixedTime(new Date(day+'T11:00:00Z'));
  await page.route('**/api/**',route=>route.abort());
  await mockDashboardApi(page);
  const run={id:'111',date:day,name:'Lagana',intent:'easy',type:'running',km:5,stored:0,repeats:0};
  const local={ok:true,activityId:run.id,day,revision:0,events:[],work:[],km:[]};
  await page.route('**/api/analytics/run-performance?*',r=>r.fulfill({json:{ok:true,day,days:28,first:shift(day,-27),start:shift(day,-55),error:{pace:{n:0,value:null},pulse:{n:0,value:null}},saved:[],plan:null,comparisons:[],runs:[run]}}));
  await page.route('**/api/analytics/run-local?*',r=>r.fulfill({json:local}));
  await page.route('**/api/analytics/run-archive',r=>{
    expect(r.request().postDataJSON()).toEqual({day,activityId:run.id});
    return r.fulfill({json:{...local,km:[{km:1}]}});
  });
  await page.goto('/#my-performance');
  const root=page.locator('#my-performance-root');
  await root.locator('.record').click();
  await expect(root.getByLabel('Minuta od starta')).toHaveCount(0);
  await expect(root.getByRole('link',{name:'Unos tijekom trčanja i mjerenja'})).toHaveAttribute('href','#run-analysis');
  await root.getByRole('button',{name:'Dohvati mjerenja s Garmina'}).click();
  await expect(root.locator('.record')).toContainText('1 km spremljeno');
});

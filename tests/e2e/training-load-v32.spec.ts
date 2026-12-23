import {test,expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

test.use({serviceWorkers:'block',reducedMotion:'reduce',hasTouch:true});
const day='2026-10-28';
const shift=(date:string,n:number)=>new Date(Date.parse(date)+n*86400000).toISOString().slice(0,10);

for(const width of [320,1366])test('V3.2 one weekly plan and dated totals '+width,async({page})=>{
  await page.setViewportSize({width,height:844});
  await page.clock.setFixedTime(new Date(day+'T11:00:00Z'));
  await page.route('**/api/**',route=>route.abort());
  await mockDashboardApi(page,{expandedOverview:true});
  // One logged run belongs to the selected date, not the preceding day.
  const run={date:day,id:'123',name:'Easy',type:'running',isRun:true,isSauna:false,
    distanceMeters:6250,durationSeconds:1800,trainingLoad:75};
  await page.route('**/api/analytics/training-log?*',async route=>{
    const date=new URL(route.request().url()).searchParams.get('day')!;
    const coverage=Object.fromEntries(Array.from({length:365},(_,i)=>[shift(date,-i),true]));
    await route.fulfill({json:{ok:true,date,coverage,activities:date===day?[run]:[],history:[]}});
  });
  await page.route('**/api/analytics/overview-week?*',async route=>{
    const start=new URL(route.request().url()).searchParams.get('start')!;
    const days=Array.from({length:7},(_,i)=>{
      const date=shift(start,i), matched=date===day;
      return {date,activities:matched?[run]:[],planCoverage:'complete',activityCoverage:date>day?'future':'complete',
        plans:[day,shift(day,1),shift(day,3)].includes(date)?[{id:'p'+i,date,allDay:true,title:'Easy '+i,
          distanceKm:6,description:'Plan '+i,link:{state:matched?'matched':'none',activityId:matched?'123':null,
          version:0,candidates:[]}}]:[]};
    });
    const planned=days.filter(d=>d.plans.length).length,completed=Number(days.some(d=>d.activities.length));
    const totals={planned,completed,partial:false,seconds:completed*1800,actualKm:completed*6.25,
      plannedKm:planned*6,remainingKm:(planned-completed)*6};
    await route.fulfill({json:{ok:true,start,end:days[6].date,today:day,days,totals}});
  });
  await page.goto('/#training-load');
  const box=page.locator('#ps-summary .ps-schedule');
  const distance=page.locator('#ps-summary .ps-km strong');
  await expect(distance).toHaveText('6,3 km');
  await expect(box.locator('[data-plan-key]')).toHaveCount(1);
  await expect(box.locator('a.ps-row')).toHaveAttribute('data-plan-key','p3');
  expect(await box.evaluate(e=>e.scrollWidth-e.clientWidth)).toBeLessThanOrEqual(1);
  const next=box.locator('a.ps-row');
  await expect(next).toHaveAccessibleName(/Sljedeći termin · Čet, 29[.] lis Easy 3 · 6,0 km/);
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
  await expect(page.locator('#ps-agenda > p').first()).toHaveText('U planu 3 · 18,0 km');
  await expect(page.locator('#ps-agenda details[open] p')).toHaveText('Plan 3');
  // The full calendar totals belong to Overview, not the next-session card.
  await page.goto('/#day-week');
  const stats=page.locator('.wk-stats');
  for(const [label,value] of [['Planirano','18 km'],['Otrčano','6,25 km'],['Do cilja','12 km']]){
    const stat=stats.locator('div').filter({has:page.getByText(label,{exact:true})});
    await expect(stat.locator('dd')).toHaveText(value);
    await expect(stat).toBeVisible();
  }
  await page.goto('/#training-load');
  await expect(distance).toHaveText('6,3 km');
  await page.locator('#ps-prev').click();
  await expect(page.locator('#date')).toHaveValue(shift(day,-1));
  await expect(distance).toHaveText('0,0 km');
  await expect(next).toHaveAttribute('data-plan-key','p2');
  await page.locator('.quick-nav [href="#training-trends"]').click();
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

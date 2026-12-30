import {test, expect, type Page} from '@playwright/test';
import {mockDashboardApi, dashboardPayload} from './fixtures';

test.use({serviceWorkers:'block',reducedMotion:'reduce'});
const date='2026-10-31';
const profile={max:194,rest:49,coefficients:'male',date,floors:[95,116,132,147,165]};
const runs=['105','104'].map((id,i)=>({
  id,day:date,date:date+(i?'T09:00:00':'T16:00:00'),type:'running',name:i?'Jutarnje trčanje':'Popodnevno trčanje',
  indoor:false,isRun:true,distanceMeters:2000,meters:2000,durationSeconds:600,paceSecondsPerKm:300,
  avgHeartRate:140,trainingLoad:23,bins:40,laps:i?2:0,km:2,hill:0
}));
const timeline=Array.from({length:41},(_,i)=>i);
const path=timeline.map(i=>[50+10*i,170+110*Math.sin(i/6)]);
const bins=timeline.slice(0,-1).map(i=>[i*15,(i+1)*50,110+2*i,3+i%6/10,280+i,100,172]);
const line=path.flatMap(([x,y])=>[x*100,Math.round(y*100)]);
const feature=['street','Ulica sporta',[line]];
const background={ok:true,available:true,metersPerUnit:5,features:[
  feature,['park','',[[0,0,20000,0,20000,15000,0,15000,0,0]]],['city','Primjer',[[25000,19000]]]
]};
const missing={value:null,knownSum:null,total:0,covered:0,estimated:false};
const food={date:'2026-10-30',complete:false,entryCount:0,targets:{},metrics:{carbs:{...missing,unit:'g',recorded:missing},kcal:{...missing,unit:'kcal'}}};
const context={metrics:{sleepSeconds:{reference:{current:null,median28d:null,unit:'s'}}},previousTraining:{date:food.date,load:null,activityCoverage:false,activityCount:0}};

async function openAnalysis(page:Page,width:number,aligned=false,beforeOpen?:()=>Promise<void>){
  await page.setViewportSize({width,height:900});
  await page.clock.setFixedTime(new Date(date+'T17:00:00Z'));
  await mockDashboardApi(page,{expandedOverview:true});
  const errors:string[]=[], external:string[]=[];
  page.on('pageerror',err=>errors.push(err.name));
  page.on('request',req=>{if(/^https?:/.test(req.url())&&new URL(req.url()).hostname!=='127.0.0.1')external.push('unexpected')});
  const model=dashboardPayload(date);
  Object.assign(model.normalized,{activity:runs[0],activities:runs,activitiesOnDate:runs});
  await page.route('**/api/dashboard?**', r=>r.fulfill({json:model}));
  await page.route('**/api/analytics/training-nutrition?**', r=>r.fulfill({json:{
    ok:true,date,start:'2026-10-24',windowDays:7,food,context,
    workouts:runs.map(run=>({run:{...run,date},groups:[],mixed:false,verdict:'unavailable'})),
    coverage:{completeDays:7,expectedDays:7,selectedDayComplete:true}
  }}));
  const calls={gps:0,saves:0};
  const review={watchRpe:3,watchFeel:50,manualRpe:null as number|null,manualFeel:null,checkedAt:null};
  await page.route('**/api/analytics/run-catalog',r=>r.fulfill({json:{ok:true,items:runs}}));
  await page.route('**/api/analytics/run-gps-index',r=>{
    calls.gps++;
    return r.fulfill({json:{ok:true,states:{105:'recorded',104:'no_gps'}}});
  });
  await page.route('**/api/analytics/run-insights/*?**', r=>{
    const url=new URL(r.request().url()),id=url.pathname.split('/').pop();
    const item=runs.find(x=>x.id===id)!;
    const gps=id==='105'&&url.searchParams.get('route')==='true';
    return r.fulfill({json:{ok:true,profile,review,run:{
      ...item,s:{distanceMeters:2000,durationSeconds:600,elapsedSeconds:600,power:295,avgHeartRate:140,maxHeartRate:178,calories:200,elevationGain:8},
      km:[1,2].map(km=>({km,pace:300,power:295,pulse:140,coverage:1,pulseCoverage:1})),
      bins,period:15,hill:{},zones:[0,80,440,80,0],weather:{},
      laps:id==='104'&&aligned?[
        {distanceMeters:800,durationSeconds:244,avgHeartRate:135,power:281,elevationGain:2},
        {distanceMeters:1200,durationSeconds:356,avgHeartRate:144,power:305,elevationGain:6}
      ]:[],
      unalignedLaps:id==='104'&&!aligned?[950,1000].map(distanceMeters=>({distanceMeters,durationSeconds:300,
        avgHeartRate:155,power:250,elevationGain:0})):[],
      path:gps?path:[],gpsState:gps?'recorded':'no_gps',
      gps:gps?{times:timeline.map(n=>n*15),fractions:timeline.map(n=>n/40),breaks:[],meters:2000,offset:0}:undefined
    }}});
  });
  await page.route('**/api/analytics/run-map/105?**',r=>r.fulfill({json:background}));
  await page.route('**/api/analytics/activity-review/105?**',r=>{
    expect(r.request().method()).toBe('POST');
    expect(r.request().postDataJSON()).toEqual({rpe:6});
    calls.saves++;review.manualRpe=6;
    return r.fulfill({json:{ok:true,...review}});
  });
  await beforeOpen?.();
  await page.goto('/#run-analysis');
  const panel=page.locator('#run-analysis-panel'),detail=panel.locator('.new-insights[data-activity]');
  await expect(detail).toHaveAttribute('data-activity','105');
  return {panel,detail,calls,errors,external};
}

function conditions(){
  return {
    ok:true,activityId:'105',reason:null,
    weather:{status:'available',source:'Open-Meteo',temp:8.5,humidity:77,rain:0,wind:12,direction:0,gust:24},
    wind:{status:'available',coverage:1,headMeters:1000,tailMeters:1000,crossMeters:0},
    segments:[8.3,-4.5].map((head,i)=>({km:i+1,expected:1000,meters:1000,coverage:1,head,cross:2.6,pace:300,hr:140,ascent:0}))
  };
}

test('Kasni odgovor za vrijeme dopunjuje graf uz očuvanu rutu i odabir',async({page})=>{
  let release!:()=>void;
  const pending=new Promise<void>(resolve=>{release=resolve});
  let requests=0;
  const {panel,detail,errors,external}=await openAnalysis(page,390,false,async()=>{
    await page.route('**/api/activities/105/conditions',async route=>{
      requests++;
      await pending;
      await route.fulfill({json:conditions()});
    });
  });
  const card=detail.locator('#uvjeti'),chart=card.getByRole('slider');
  await expect(chart).toHaveCount(0);
  const power=detail.locator('.map-card [data-metric=power]');
  await power.click();
  await detail.locator('#dionice tbody button').first().click();
  await expect(detail.locator('.sticky-selection')).toBeVisible();
  release();
  await expect(chart).toHaveAccessibleName(/Čeoni vjetar/);
  await expect(power).toHaveAttribute('aria-pressed','true');
  await expect(detail.locator('.sticky-selection')).toBeVisible();
  for(const text of ['8,5 °C','77 %','12,0 km/h','24,0 km/h','0 °','0,0 mm'])await expect(card.locator('dl')).toContainText(text);
  await chart.press('Home');
  await expect(chart).toHaveAttribute('aria-valuetext',/\+8,3 km\/h/);
  await chart.press('End');
  await expect(chart).toHaveAttribute('aria-valuetext',/-4,5 km\/h/);
  await card.getByRole('button',{name:'Vjetar po kilometrima'}).click();
  const list=panel.getByRole('list',{name:'Uvjeti po kilometrima'});
  await expect(list).toBeFocused();
  await expect(list.locator('li').first()).toContainText('U prsa 8,3 km/h');
  await expect(list.locator('li').last()).toContainText('U leđa 4,5 km/h');
  await expect(list.locator('li').last()).toContainText('Bočno 2,6 km/h');
  expect(requests).toBe(1);
  await panel.locator('#activity-chooser').selectOption('104');
  await expect(detail).toHaveAttribute('data-activity','104');
  await expect(chart).toHaveCount(0);
  await expect(card).not.toContainText('12,0 km/h');
  expect(errors).toEqual([]);
  expect(external).toEqual([]);
});

test('Uvjeti prije detalja poštuju nulu i prag pokrića te se dopunjuju na ponovni dohvat',async({page})=>{
  const {panel,detail,errors}=await openAnalysis(page,1366,false,async()=>{
    const ready=page.waitForResponse('**/api/activities/105/conditions');
    await page.route('**/api/analytics/run-insights/105?**',async route=>{
      await ready;
      await route.fallback();
    });
    await page.route('**/api/activities/105/conditions**',route=>{
      const data=conditions();
      if(!route.request().url().includes('retry=true')){
        Object.assign(data.wind,{status:'partial',coverage:.94});
        Object.assign(data.weather,{wind:0,direction:null,gust:0});
        Object.assign(data.segments[0],{head:0,coverage:.95});
        data.segments[1].coverage=.94;
      }
      return route.fulfill({json:data});
    });
  });
  const card=detail.locator('#uvjeti'),chart=card.getByRole('slider');
  await expect(card.locator('dl')).toContainText('0,0 km/h');
  await expect(card.locator('dl')).not.toContainText('Smjer vjetra');
  await expect(chart).toHaveAttribute('aria-valuetext',/vjetar 0,0 km\/h/);
  await chart.press('End');
  await expect(chart).toHaveAttribute('aria-valuetext',/vjetar — km\/h/);
  await panel.getByRole('button',{name:'Ponovno učitaj uvjete'}).click();
  await expect(card.locator('dl')).toContainText('12,0 km/h');
  await expect(chart).toHaveAttribute('aria-valuetext',/-4,5 km\/h/);
  expect(errors).toEqual([]);
});

for(const width of [390,1366]){
 test('Studio analysis, original context, review and local map at '+width,async({page})=>{
  const {panel,detail,calls,errors,external}=await openAnalysis(page,width);
  await expect(panel.locator('.workout')).toContainText('Popodnevno trčanje');
  await expect(detail.locator('.metric-item')).toHaveCount(11);
  const card=detail.locator('.map-card');
  await expect(card.locator('.osm-credit')).toBeVisible();
  expect(calls.gps).toBe(0);
  for(const theme of ['light','dark']){
    const button=card.locator('[data-theme='+theme+']');
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed','true');
    await expect.poll(()=>card.locator('.osm-base').evaluate(node=>{
      const c=(node as HTMLCanvasElement).getContext('2d')!;
      return c.getImageData(8,8,1,1).data[0]>128;
    })).toBe(theme==='light');
    for(const k of ['power','hr','pace']){
      await card.locator('[data-metric='+k+']').click();
      await expect(card.locator('.intensity-legend')).toBeVisible();
      await expect.poll(()=>card.locator('.intensity-segment').count()).toBeGreaterThan(1);
    }
  }
  await card.locator('.surface').press('Home');
  await card.locator('.surface').press('Shift+ArrowRight');
  await expect(card.locator('.marker')).toContainText('1,00 km');
  await expect(detail.locator('.hero .tooltip')).toBeVisible();
  await card.locator('.surface').press('Escape');
  await panel.locator('.quick-review').click();
  const dialog=page.locator('dialog[open]').filter({hasText:'Napor (RPE)'});
  await dialog.locator('.levels label').nth(6).click();
  await dialog.getByRole('button',{name:'Spremi ocjenu'}).click();
  await expect.poll(()=>calls.saves).toBe(1);
  await dialog.getByRole('button',{name:'Zatvori detalje aktivnosti'}).click();
  await panel.locator('#activity-chooser').selectOption('104');
  await expect(detail).toHaveAttribute('data-activity','104');
  await expect(card).toHaveCount(0);
  await expect(panel.locator('.gps-note')).toBeVisible();
  await expect(panel.locator('.workout')).toContainText('Jutarnje trčanje');
  await panel.locator('#activity-filter').selectOption('split');
  await expect(panel.locator('#activity-chooser option')).toHaveCount(1);
  const laps=detail.locator('#dionice');
  await expect(laps.getByRole('heading',{name:'Dionice sata'})).toBeVisible();
  await expect(laps).toContainText('Zbroj dionica');
  await expect(laps).toContainText('Prosjek dionica 5:08');
  await expect(laps.locator('tbody tr')).toHaveCount(2);
  await expect(laps.locator('tbody button')).toHaveCount(0);
  if(width===390){
    await expect(laps.locator('table')).toBeHidden();
    const mobile=laps.locator('.mobile-laps');
    await expect(mobile.locator('li')).toHaveCount(2);
    await mobile.locator('summary').first().click();
    await expect(mobile.locator('dl').first()).toContainText('155 bpm');
    await expect(mobile.getByRole('button',{name:/Odaberi dionicu/})).toHaveCount(0);
  }
  await laps.locator('button.compare').click();
  await laps.locator('button.swap').click();
  await expect(laps.getByLabel('Dionica A',{exact:true})).toHaveValue('1');
  await expect(detail.locator('.sticky-selection')).toHaveCount(0);
  await expect(detail.locator('#puni-kilometri tbody button')).toHaveCount(2);
  await expect(detail.locator('#puni-kilometri table')).toBeVisible();
  await expect(detail.locator('#puni-kilometri .mobile-laps')).toHaveCount(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
  await panel.locator('#activity-filter').selectOption('gps');
  await expect(detail).toHaveAttribute('data-activity','105');
  await expect(card.locator('.osm-credit')).toBeVisible();
  expect(calls.gps).toBe(1);
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
  expect(errors).toEqual([]);
  expect(external).toEqual([]);
 });
}

test('Dionice sata zadržavaju odabir i usporedbu pri promjeni širine',async({page})=>{
  const {panel,detail,errors,external}=await openAnalysis(page,390,true);
  await panel.locator('#activity-chooser').selectOption('104');
  await expect(detail).toHaveAttribute('data-activity','104');
  const laps=detail.locator('#dionice'),table=laps.locator('table'),mobile=laps.locator('.mobile-laps');
  const fits=()=>expect.poll(()=>laps.evaluate(el=>[el,...el.querySelectorAll('.mobile-laps li,.comparison,.pair')].every(
    node=>node.scrollWidth<=node.clientWidth+1))).toBe(true);
  await expect(mobile).toBeVisible();
  await expect(table).toBeHidden();
  await expect(mobile.locator('li')).toHaveCount(2);
  const first=mobile.locator('li').first(),summary=first.locator('summary');
  for(const text of ['1','0,80 km','4:04','5:05'])await expect(summary).toContainText(text);
  await expect(first.locator('dl')).toBeHidden();
  await summary.press('Enter');
  await expect(first.locator('dl')).toBeVisible();
  for(const text of ['Prolaz','4:04','Puls','135 bpm','Snaga','281 W','Uspon','2 m']){
    await expect(first.locator('dl')).toContainText(text);
  }
  const pick=first.getByRole('button',{name:'Odaberi dionicu 1',exact:true});
  await expect(pick).toHaveAttribute('aria-pressed','false');
  await pick.click();
  await expect(pick).toHaveAttribute('aria-pressed','true');
  await expect(detail.locator('.sticky-selection')).toContainText('0,80 km');
  await laps.locator('button.compare').click();
  await laps.locator('button.swap').click();
  const a=laps.getByLabel('Dionica A',{exact:true});
  await expect(a).toHaveValue('1');
  await fits();

  await page.setViewportSize({width:1366,height:900});
  await expect(mobile).toBeHidden();
  await expect(table).toBeVisible();
  await expect(table.locator('thead th:visible')).toHaveCount(9);
  await expect(table.locator('tbody tr')).toHaveCount(2);
  await expect(table.locator('tbody button').first()).toHaveAttribute('aria-pressed','true');
  await expect(a).toHaveValue('1');
  await table.locator('tbody button').last().click();
  await expect(detail.locator('.sticky-selection')).toContainText('2,00 km');
  await fits();

  await page.setViewportSize({width:320,height:740});
  await expect(table).toBeHidden();
  await expect(mobile).toBeVisible();
  const second=mobile.locator('li').last();
  await second.locator('summary').click();
  await expect(second.locator('dl')).toContainText('10:00');
  const current=second.getByRole('button',{name:'Odaberi dionicu 2',exact:true});
  await expect(current).toHaveAttribute('aria-pressed','true');
  await fits();
  await laps.getByRole('button',{name:'Sve dionice',exact:true}).click();
  await expect(current).toHaveAttribute('aria-pressed','false');
  await expect(detail.locator('.sticky-selection')).toHaveCount(0);
  expect(errors).toEqual([]);
  expect(external).toEqual([]);
});

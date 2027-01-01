import {runMetrics,runTab} from './run-navigation';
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

async function openAnalysis(page:Page,width:number,aligned=false,beforeOpen?:()=>Promise<void>,indoor=false){
  await page.setViewportSize({width,height:905});
  await page.clock.setFixedTime(new Date(date+'T17:00:00Z'));
  await mockDashboardApi(page,{expandedOverview:true});
  const errors:string[]=[], external:string[]=[];
  page.on('pageerror',err=>errors.push(err.name||err.message||'Nepoznata greška preglednika'));
  page.on('request',req=>{if(/^https?:/.test(req.url())&&new URL(req.url()).hostname!=='127.0.0.1')external.push('unexpected')});
  const model=dashboardPayload(date);
  const items=indoor?[{...runs[0],indoor:true,type:'treadmill_running'},runs[1]]:runs;
  Object.assign(model.normalized,{activity:items[0],activities:items,activitiesOnDate:items});
  await page.route('**/api/dashboard?**', r=>r.fulfill({json:model}));
  await page.route('**/api/analytics/training-nutrition?**', r=>r.fulfill({json:{
    ok:true,date,start:'2026-10-24',windowDays:7,food,context,
    workouts:items.map(run=>({run:{...run,date},groups:[],mixed:false,verdict:'unavailable'})),
    coverage:{completeDays:7,expectedDays:7,selectedDayComplete:true}
  }}));
  const calls={gps:0,saves:0};
  const review={watchRpe:3,watchFeel:50,manualRpe:null as number|null,manualFeel:null as number|null,checkedAt:null};
  await page.route('**/api/analytics/run-catalog',r=>r.fulfill({json:{ok:true,items}}));
  await page.route('**/api/analytics/run-gps-index',r=>{
    calls.gps++;
    return r.fulfill({json:{ok:true,states:{105:'recorded',104:'no_gps'}}});
  });
  await page.route('**/api/analytics/run-insights/*?**', r=>{
    const url=new URL(r.request().url()),id=url.pathname.split('/').pop();
    const item=items.find(x=>x.id===id)!;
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
    expect(r.request().postDataJSON()).toEqual({rpe:6,feel:75});
    calls.saves++;review.manualRpe=6;review.manualFeel=75;
    return r.fulfill({json:{ok:true,...review}});
  });
  await beforeOpen?.();
  await page.goto('/#run-analysis');
  const panel=page.locator('#run-analysis-panel'),detail=panel.locator('.new-insights[data-activity]');
  await expect(detail).toHaveAttribute('data-activity','105');
  return {panel,detail,calls,errors,external};
}

test.describe('Izravno otvaranje Analize',()=>{
  test.use({hasTouch:true});
  test('Prečaci Pregleda čekaju raspored pri povratku iz Analize',async({page})=>{
    let release!:()=>void;
    const held=new Promise<void>(resolve=>{release=resolve});
    let requested=false;
    await page.route(/\/assets\/mount-[\w-]+\.js$/,async route=>{
      requested=true;
      await held;
      await route.continue();
    });
    const {panel,errors,external}=await openAnalysis(page,390,true);
    const link=page.locator('.navigation-dock a[href="#day-flow"]');
    const overview=page.locator('#dashboard-tab-overview');
    try {
      await overview.tap();
      await expect.poll(()=>requested).toBe(true);
      await expect(link).toBeAttached();
      await expect(link).toBeHidden();
      await page.locator('#dashboard-tab-performance').tap();
      await expect(panel).toBeVisible();
      await expect(page.locator('#ps-mobile a[href="#run-analysis"]')).toBeVisible();
      await overview.tap();
    } finally {release()}
    await link.tap();
    await expect(page).toHaveURL(/#day-flow$/);
    await expect(page.locator('#day-flow')).toBeInViewport();
    expect([...errors,...external]).toEqual([]);
  });

  test('Povratak na Pregled uz animacije i promjenu širine čuva prečace',async({page})=>{
    await page.emulateMedia({reducedMotion:'no-preference'});
    const {panel,detail,errors,external}=await openAnalysis(page,390,true);
    const dock=page.locator('.dashboard-tabs');
    const settle=()=>page.evaluate(()=>new Promise<void>(resolve=>
      requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
    await expect(page.locator('#startup-status')).toBeHidden();
    await page.evaluate(async()=>{await document.fonts.ready});
    await detail.getByRole('button',{name:'Karta',exact:true}).tap();
    await settle();
    await expect(detail.locator('.map-card button').first()).toBeInViewport({ratio:1});
    for(const name of ['Pokazatelji','Usporedba','Dionice','Pregled']){
      const tab=panel.getByRole('tab',{name,exact:true});
      await tab.tap();
      await settle();
      await expect(tab).toHaveAttribute('aria-selected','true');
    }
    await dock.getByRole('tab',{name:'Pregled',exact:true}).tap();
    await expect(page.locator('#day-week')).toBeVisible();
    await settle();
    await dock.getByRole('tab',{name:'Trening & Load'}).tap();
    await expect(panel).toBeVisible();
    for(const width of [1041,1040,1440,390]){
      await page.setViewportSize({width,height:740});
      const host=width>1040?'#ps-rail':'#ps-mobile';
      await expect(page.locator(host+' a[href="#run-analysis"]')).toBeInViewport({ratio:0.95});
    }
    await settle();
    expect([...errors,...external]).toEqual([]);
  });

  for(const [width,method] of [[390,'tap'],[1440,'click']] as const)for(const name of ['Karta','Graf']){
    test(name+' ostaje u vidljivom dijelu nakon prvog odabira na '+width,async({page})=>{
      const {detail,errors,external}=await openAnalysis(page,width,true);
      const target=name==='Karta'?detail.locator('.map-card button').first():
        detail.getByRole('button',{name:'Udaljenost',exact:true});
      const shortcut=detail.getByRole('button',{name,exact:true});
      await expect(page.locator('#startup-status')).toBeHidden();
      await page.evaluate(async()=>{
        await document.fonts.ready;
        document.querySelector('#app-content')!.scrollTo({top:0,behavior:'instant'});
      });
      await shortcut[method]();
      // Let the browser settle before inspecting the destination. An early
      // geometry read can itself change fragment alignment in WebKit.
      await page.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
      await expect(target).toBeFocused();
      await expect(target).toBeInViewport({ratio:1});
      await page.locator('.dashboard-tabs').getByRole('tab',{name:'Pregled',exact:true}).click();
      const links=page.locator('.navigation-dock .quick-nav-links');
      await links.locator('a[href="#day-flow"]').click();
      await expect(page.locator('#day-flow')).toBeInViewport();
      expect([...errors,...external]).toEqual([]);
    });
  }
});

test('Podloga se vraća nakon ponovne veze sa Studijem bez učitavanja stranice',async({page})=>{
  let hits=0,available=false;
  const {detail,errors,external}=await openAnalysis(page,390,false,async()=>{
    await page.route('**/api/analytics/run-map/105?**',r=>{
      hits++;
      return available?r.fulfill({json:background}):r.abort('failed');
    });
  });
  const map=detail.locator('.map-card');
  await expect(map.getByRole('button',{name:'Ponovno učitaj kartu'})).toBeVisible();
  available=true;
  await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  await expect(map.locator('.osm-credit')).toBeVisible();
  await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  await page.waitForTimeout(170);
  expect(hits).toBe(2);
  expect([...errors,...external]).toEqual([]);
});

test('Nedostupan izvadak ne skriva trag ni traži beskonačne pokušaje',async({page})=>{
  let hits=0;
  const {detail,errors,external}=await openAnalysis(page,390,false,async()=>{
    await page.route('**/api/analytics/run-map/105?**',r=>{
      hits++;
      return r.fulfill({json:{ok:true,available:false}});
    });
  });
  const map=detail.locator('.map-card');
  await expect(map.getByText('Za ovo područje nema lokalne podloge.')).toBeVisible();
  await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  await page.waitForTimeout(210);
  await expect(map.locator('.route-track')).toBeVisible();
  expect(hits).toBe(1);
  expect([...errors,...external]).toEqual([]);
});

test('Veći okvir zadržava zadnju podlogu pri pogrešci i nudi ponovni pokušaj',async({page})=>{
  let offline=false,failed=0;
  const {detail,errors,external}=await openAnalysis(page,1440,false,async()=>{
    await page.route('**/api/analytics/run-map/105?**',r=>{
      if(!offline)return r.fulfill({json:background});
      failed++;
      return r.abort('failed');
    });
  });
  const map=detail.locator('.map-card'),area=map.locator('.route-map');
  await expect(map.locator('.osm-credit')).toBeVisible();
  offline=true;
  await area.evaluate(node=>{node.style.width='1040px';node.style.height='302px'});
  const retry=map.getByRole('button',{name:'Ponovno učitaj kartu'});
  await expect(retry).toBeVisible();
  await expect(map.locator('.osm-credit')).toBeVisible();
  await expect(map.locator('.osm-base')).toHaveCSS('opacity','1');
  await area.evaluate(node=>{node.style.width='';node.style.height=''});
  await expect(retry).toHaveCount(0);
  expect(failed).toBe(1);
  await expect(map.locator('.osm-credit')).toBeVisible();
  expect([...errors,...external]).toEqual([]);
});

for(const width of [320,1440])test('Listanje trčanja strelicama, gestom i tipkovnicom na '+width,async({page})=>{
  const {panel,detail,errors,external}=await openAnalysis(page,width,true);
  await expect(detail.locator('.metric-item:visible')).toHaveCount(11);
  await expect(detail.locator('.run-pager:visible')).toHaveCount(0);
  await detail.getByRole('button',{name:'Karta',exact:true}).click();
  await expect(detail.locator('.map-card button').first()).toBeFocused();
  await detail.getByRole('button',{name:'Graf',exact:true}).click();
  await expect(detail.getByRole('button',{name:'Udaljenost',exact:true})).toBeFocused();
  await runTab(panel,'Pokazatelji');
  const current=panel.locator('.run-pager:visible'),picker=current.locator('select');
  await expect(current.locator('.step[aria-pressed=true] span')).toBeVisible();
  const ids=await picker.locator('option').evaluateAll(nodes=>nodes.map(n=>(n as HTMLOptionElement).value));
  expect(ids.length).toBeGreaterThan(2);
  const next=panel.getByRole('button',{name:'Sljedeća skupina pokazatelja'});
  await next.click();
  await expect(picker).toHaveValue(ids[1]);
  await next.press('ArrowLeft');
  await expect(picker).toHaveValue(ids[0]);
  await next.press('ArrowLeft');
  await expect(picker).toHaveValue(ids.at(-1)!);
  await next.press('ArrowRight');
  await expect(picker).toHaveValue(ids[0]);
  await current.evaluate(node=>{
    for(const [name,x] of [['touchstart',179],['touchend',53]] as const){
      const e=new Event(name,{bubbles:true}),point={clientX:x,clientY:75,identifier:1};
      Object.assign(e,{touches:name==='touchstart'?[point]:[],changedTouches:[point]});
      node.dispatchEvent(e);
    }
  });
  await expect(picker).toHaveValue(ids[1]);
  await picker.selectOption('puls');
  await expect(detail.locator('#puls')).toBeVisible();
  await runTab(panel,'Usporedba');
  await panel.getByRole('button',{name:'Sljedeća usporedba'}).click();
  await expect(picker).toHaveValue('direct');
  await expect(panel.getByRole('heading',{name:'Usporedi dva trčanja'})).toBeVisible();
  await panel.getByRole('button',{name:'Prethodna usporedba'}).click();
  await expect(picker).toHaveValue('similar');
  await panel.locator('#activity-chooser').selectOption('104');
  await expect(detail).toHaveAttribute('data-activity','104');
  await runTab(panel,'Dionice');
  await expect(picker).toHaveValue('watch');
  await panel.getByRole('button',{name:'Sljedeći prikaz dionica'}).click();
  await expect(picker).toHaveValue('km');
  await panel.getByRole('button',{name:'Prethodni prikaz dionica'}).click();
  await expect(picker).toHaveValue('watch');
  await expect(detail.locator('.lap-card')).toContainText('Dionice sata');
  expect(await current.evaluate(n=>n.scrollWidth<=n.clientWidth+1)).toBe(true);
  expect([...errors,...external]).toEqual([]);
});

test('Vrijeme ne briše spremljenu podlogu pri prekidu i povratku veze',async({page})=>{
  const requests:string[]=[];
  let offline=false;
  const {detail,errors,external}=await openAnalysis(page,1920,false,async()=>{
    await page.route('**/api/analytics/run-map/105?**', r=>{
      requests.push(new URL(r.request().url()).search);
      return offline?r.abort('failed'):r.fulfill({json:background});
    });
  });
  const map=detail.locator('.map-card');
  await expect(map.locator('.osm-credit')).toBeVisible();
  await map.getByRole('button',{name:'Ruta',exact:true}).click();
  await page.waitForTimeout(280);
  offline=true;
  const start=requests.length;
  for(const name of ['Vrijeme','Udaljenost','Vrijeme']){
    await detail.getByRole('button',{name,exact:true}).click();
    await expect(detail.getByRole('button',{name,exact:true})).toHaveAttribute('aria-pressed','true');
    await page.waitForTimeout(300);
    expect(requests.slice(start)).toEqual([]);
    await expect(map.locator('.osm-credit')).toBeVisible();
  }
  await map.locator('[data-theme=light]').click();
  await expect(map.locator('.osm-credit')).toBeVisible();
  expect([...errors,...external]).toEqual([]);
});
test('Nakon prekida ponavlja se samo dohvat lokalne karte, a trag ostaje',async({page})=>{
  let hits=0;
  const {detail,errors,external}=await openAnalysis(page,390,false,async()=>{
    await page.route('**/api/analytics/run-map/105?**',r=>++hits===1?r.abort('failed'):r.fulfill({json:background}));
  });
  const map=detail.locator('.map-card');
  await expect(map.locator('.route-track')).toBeVisible();
  const retry=map.getByRole('button',{name:'Ponovno učitaj kartu'});
  await expect(retry).toBeVisible({timeout:2600});
  await retry.press('Enter');
  await expect(map.locator('.osm-credit')).toBeVisible();
  await expect(map.locator('.route-track')).toBeVisible();
  await expect(retry).toHaveCount(0);
  expect(hits).toBe(2);
  expect([...errors,...external]).toEqual([]);
});

function conditions(){
  return {
    ok:true,activityId:'105',reason:null,
    weather:{status:'available',source:'Open-Meteo',temp:8.5,humidity:77,rain:0,wind:12,direction:0,gust:24},
    wind:{status:'available',coverage:1,headMeters:1000,tailMeters:1000,crossMeters:0},
    segments:[8.3,-4.5].map((head,i)=>({km:i+1,expected:1000,meters:1000,coverage:1,head,cross:2.6,pace:300,hr:140,ascent:0}))
  };
}

for(const scenario of ['dopuna dnevnog sažetka','izmjena drugog trčanja','izmjena odabranog trčanja']) {
 test('Naknadno učitavanje • '+scenario,async({page})=>{
  let finish!:()=>void;
  const continuation=new Promise<void>(resolve=>{finish=resolve});
  const reads={catalog:0,conditions:0,reports:0};
  const {panel,detail,errors}=await openAnalysis(page,390,false,async()=>{
    page.on('request',req=>{
      const path=new URL(req.url()).pathname;
      if(path.endsWith('/run-catalog'))reads.catalog++;
      if(path.endsWith('/training-nutrition'))reads.reports++;
    });
    await page.route('**/api/dashboard?**',async r=>{
      const next=new URL(r.request().url()).searchParams.has('continuation');
      if(next)await continuation;
      const model=dashboardPayload(date);
      const changed=scenario==='izmjena drugog trčanja'?'104':scenario==='izmjena odabranog trčanja'?'105':null;
      const activities=runs.map(run=>next&&run.id===changed?{...run,distanceMeters:2100}:run);
      Object.assign(model.normalized,{activity:activities[0],activities,activitiesOnDate:activities});
      if(next)Object.assign(model.normalized,{energyHistory:[{date,activeCalories:512}]});
      await r.fulfill({json:{...model,generatedAt:date+(next?'T07:01:00':'T07:00:00'),continuation:next?null:'part2'}});
    });
    await page.route('**/api/activities/105/conditions',r=>{
      reads.conditions++;
      return r.fulfill({json:conditions()});
    });
  });
  await expect(detail.getByRole('button',{name:'Vjetar po kilometrima'})).toBeVisible();
  expect(reads.conditions).toBe(1);
  const old=reads.reports;
  finish();
  await expect.poll(()=>reads.reports).toBeGreaterThan(old);
  await runMetrics(panel,'uvjeti');
  await expect(detail.locator('#uvjeti dl')).toContainText('12,0 km/h');
  expect(reads.catalog).toBe(scenario==='dopuna dnevnog sažetka'?1:2);
  expect(reads.conditions).toBe(scenario==='izmjena odabranog trčanja'?2:1);
  expect(errors).toEqual([]);
 });
}

test('Otvorena Analiza prikazuje dionice i FIT prije kraja istog MCP ciklusa',async({page})=>{
  let version=1,details=0,progress=0,posts=0;
  const stamp=()=>({'X-Studio-Revision':version+'/600/'+version});
  const status=()=>({ok:true,enabled:true,pending:false,running:true,completedCycles:4,registered:29,
    activeCycle:{eligible:20,processed:version,activityRevision:version===2?'2':undefined}});
  const {panel,detail,errors,external}=await openAnalysis(page,390,true,async()=>{
    await page.route('**/api/dashboard?**',r=>{
      const data=dashboardPayload(date);
      Object.assign(data.normalized,{activity:runs[0],activities:runs,activitiesOnDate:runs});
      return r.fulfill({headers:stamp(),json:{...data,generatedAt:date+'T12:00:0'+version+'Z'}});
    });
    await page.route('**/api/source-refresh',r=>{
      if(r.request().method()==='POST')posts++;
      return r.fulfill({headers:stamp(),json:status()});
    });
    await page.route('**/api/source-refresh?progress=true',r=>{
      progress++;
      return r.fulfill({json:status()});
    });
    await page.route('**/api/analytics/run-insights/105?**',r=>{
      details++;
      return r.fulfill({json:{ok:true,profile,review:{watchRpe:3,watchFeel:50},run:{
        ...runs[0],s:{distanceMeters:2000,durationSeconds:600,avgHeartRate:140},
        km:[],bins:version===2?bins:[],period:15,hill:{},zones:[],weather:{},
        laps:version===2?[295,305].map(durationSeconds=>({durationSeconds,distanceMeters:1000,avgHeartRate:140})):[],
        unalignedLaps:[],path:[],gpsState:'no_gps'
      }}});
    });
  });
  await expect.poll(()=>progress).toBeGreaterThan(0);
  expect(details).toBe(1);
  version=2;
  await expect.poll(()=>details,{timeout:12000}).toBe(2);
  await runTab(panel,'Dionice');
  await expect(detail.locator('.lap-card:visible tbody tr')).toHaveCount(2);
  await expect(panel.locator('#activity-chooser')).toHaveValue('105');
  const count=progress;
  await expect.poll(()=>progress,{timeout:12000}).toBeGreaterThan(count);
  expect(details).toBe(2);
  expect(posts).toBe(0);
  expect([...errors,...external]).toEqual([]);
});

test('Dopuna GPS zapisa osvježava uključeni filtar bez promjene sažetka ili odabira',async({page})=>{
  let revision=1,reads=0,lists=0;
  const stamp=()=>({'X-Studio-Revision':revision+'/0/'+revision});
  const {panel,detail,errors}=await openAnalysis(page,1366,true,async()=>{
    await page.route('**/api/dashboard?**', r=>{
      const data=dashboardPayload(date);
      Object.assign(data.normalized,{activity:runs[0],activities:runs,activitiesOnDate:runs});
      return r.fulfill({headers:stamp(),json:{...data,generatedAt:date+'T12:00:0'+revision+'Z'}});
    });
    await page.route('**/api/source-refresh',r=>r.fulfill({headers:stamp(),json:{ok:true,enabled:true,pending:false,running:false}}));
    await page.route('**/api/analytics/run-catalog',r=>{
      lists++;
      return r.fulfill({json:{ok:true,items:runs}});
    });
    await page.route('**/api/analytics/run-gps-index',r=>{
      reads++;
      return r.fulfill({json:{ok:true,states:{105:'recorded',104:revision===1?'unavailable':'recorded'}}});
    });
  });
  const list=panel.locator('#activity-chooser'),filter=panel.locator('#activity-filter');
  await expect(list.locator('option')).toHaveCount(2);
  if(!await filter.isVisible())await panel.getByRole('button',{name:'Pretraži i filtriraj'}).click();
  await filter.selectOption('gps');
  await expect(list.locator('option')).toHaveCount(1);
  expect(reads).toBe(1);
  revision++;
  await page.evaluate(()=>window.dispatchEvent(new Event('dashboard:clock-minute')));
  await expect.poll(()=>lists).toBe(2);
  await expect(list.locator('option')).toHaveCount(2);
  expect(reads).toBe(2);
  await expect(filter).toHaveValue('gps');
  await expect(list).toHaveValue('105');
  await expect(detail).toHaveAttribute('data-activity','105');
  expect(errors).toEqual([]);
});

test('Brzi odabir radi prije provjere vrsta zapisa i ne tumači nepoznato kao sažetak',async({page})=>{
  let finish!:()=>void;
  const ready=new Promise<void>(resolve=>{finish=resolve});
  const requests:string[]=[];
  const {panel,detail,errors}=await openAnalysis(page,1366,true,async()=>{
    await page.route('**/api/analytics/run-catalog',async r=>{
      const quick=r.request().headers().prefer==='return=minimal';
      requests.push(quick?'picker':'full');
      if(!quick)await ready;
      const items=quick?runs.map(({id,date,day,type,name,indoor,meters})=>({id,date,day,type,name,indoor,meters})):runs;
      await r.fulfill({json:{ok:true,items,pending:quick}});
    });
  });
  const list=panel.locator('#activity-chooser'),filter=panel.locator('#activity-filter');
  await expect(list.locator('option')).toHaveCount(2);
  await expect(list).not.toContainText('Sažetak');
  await list.selectOption('104');
  await expect(detail).toHaveAttribute('data-activity','104');
  await panel.getByRole('button',{name:'Pretraži i filtriraj'}).click();
  await filter.selectOption('summary');
  await expect(panel.getByText('Provjeravam zapise…')).toBeVisible();
  await expect(list.locator('option[value="104"]')).toHaveCount(0);
  await filter.selectOption('split');
  finish();
  await expect(list.locator('option')).toHaveCount(1);
  await expect(list).toHaveValue('104');
  expect(requests).toEqual(['picker','full']);
  expect(errors).toEqual([]);
});

test('Neuspjela provjera zapisa čuva odabir, omogućuje ponavljanje i povratak tipkovnicom',async({page})=>{
  let count=0;
  const {panel,detail,errors}=await openAnalysis(page,390,true,async()=>{
    await page.route('**/api/analytics/run-catalog',async route=>{
      const quick=route.request().headers().prefer==='return=minimal';
      if(!quick && ++count===1)return route.fulfill({status:503,json:{detail:'Privremeno nedostupno'}});
      const items=quick?runs.map(({id,date,day,type,name,indoor,meters})=>({id,date,day,type,name,indoor,meters})):runs;
      await route.fulfill({json:{ok:true,items,pending:quick}});
    });
  });
  const picker=panel.locator('#izbor'),list=picker.locator('#activity-chooser');
  await expect(picker.getByRole('status')).toContainText('Vrste zapisa nisu provjerene');
  await list.selectOption('104');
  await expect(detail).toHaveAttribute('data-activity','104');
  const retry=picker.getByRole('button',{name:'Ponovi dohvat'});
  await retry.focus();
  await retry.press('Enter');
  await expect.poll(()=>count).toBe(2);
  await expect(retry).toHaveCount(0);
  await expect(list).toHaveValue('104');
  const toggle=picker.getByRole('button',{name:'Pretraži i filtriraj'});
  await toggle.focus();
  await expect(toggle).toHaveCSS('outline-style','solid');
  await toggle.press('Space');
  await expect(toggle).toHaveAttribute('aria-expanded','true');
  const find=picker.getByLabel('Pretraži',{exact:true});
  await find.fill('Kružni trening bez podudaranja');
  await expect(picker.getByRole('status')).toHaveText('Nema rezultata');
  await expect(picker.getByRole('heading',{name:'Nema trčanja za ovaj odabir'})).toBeVisible();
  await expect(detail).toHaveAttribute('data-activity','104');
  await picker.getByRole('button',{name:'Prikaži sva trčanja'}).press('Enter');
  await expect(list).toHaveValue('104');
  await expect(find).toHaveValue('');
  await find.focus();
  await page.keyboard.press('Tab');
  await expect(picker.locator('#activity-filter')).toBeFocused();
  expect(errors).toEqual([]);
});

test('Dulji naziv, podaci i odabir ostaju čitljivi u obje teme na 320 px',async({page})=>{
  const long='Dužina uz ubrzanje · 3 × 15 min u ritmu polumaratona, oporavak 5 min + rastrčavanje po ravnom';
  const {panel,detail,errors}=await openAnalysis(page,320,true,async()=>{
    await page.route('**/api/analytics/run-catalog',route=>route.fulfill({json:{ok:true,items:runs.map((r,i)=>i?r:{...r,name:long})}}));
  });
  const name=panel.locator('#izbor .selection .caption strong');
  const button=detail.locator('.ao .metric-item').first();
  for(const light of [false,true]){
    if(light)await page.locator('#studio-theme').press('Enter');
    await expect(name).toHaveText(long);
    expect(await name.evaluate(el=>el.scrollWidth<=(el.parentElement?.clientWidth??0)+1)).toBe(true);
    expect(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
    await button.focus();
    await expect(button).toHaveCSS('outline-style','solid');
    await button.press('Enter');
    const dialog=page.locator('dialog[open]');
    await expect(dialog).toHaveAccessibleName('Udaljenost');
    await expect(dialog).toHaveCSS('filter','none');
    await expect(dialog).toHaveCSS('color-scheme',light?'light':'dark');
    await page.keyboard.press('Escape');
    await expect(button).toBeFocused();
  }
  expect(errors).toEqual([]);
});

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
  await runTab(panel,'Dionice');
  const firstKm=detail.locator('.lap-card .mobile-laps li').first();
  await firstKm.locator('summary').click();
  await firstKm.getByRole('button',{name:'Odaberi dionicu 1',exact:true}).click();
  await expect(detail.locator('.lead-chart .selected')).toBeVisible();
  release();
  await expect(detail.getByRole('button',{name:'Vjetar po kilometrima'})).toBeVisible();
  await expect(power).toHaveAttribute('aria-pressed','true');
  await expect(detail.locator('.lead-chart .selected')).toBeVisible();
  await runMetrics(panel,'uvjeti');
  await expect(chart).toHaveAccessibleName(/Čeoni vjetar/);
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
  await expect(panel.getByRole('button',{name:'Vjetar po kilometrima'})).toHaveCount(0);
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
  await runMetrics(panel,'uvjeti');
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
  const picker=panel.getByRole('combobox',{name:'Odaberi trčanje',exact:true});
  await expect(picker.locator('option:checked')).toContainText('Popodnevno trčanje');
  await expect(panel.locator('.workout')).toHaveCount(0);
  await expect(detail.locator('.metric-item:visible')).toHaveCount(11);
  await expect(detail.locator('[data-field=recoveryHours]')).toContainText('Nedostupno');
  await expect(panel.getByRole('tab',{name:'Dionice',exact:true})).toBeInViewport();
  await detail.getByText('Manje pokazatelja',{exact:true}).click();
  await expect(detail.locator('.metric-item:visible')).toHaveCount(4);
  const more=detail.getByText('Više pokazatelja',{exact:true});
  await more.click();
  await expect(detail.locator('.metric-item:visible')).toHaveCount(11);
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
  await expect(dialog.getByRole('slider')).toHaveCount(0);
  await dialog.locator('.levels label').nth(6).click();
  await dialog.locator('.feel label').nth(3).click();
  await dialog.getByRole('button',{name:'Spremi ocjenu'}).click();
  await expect.poll(()=>calls.saves).toBe(1);
  await dialog.getByRole('button',{name:'Zatvori detalje aktivnosti'}).click();
  await panel.locator('.quick-review').click();
  await expect(dialog.locator('.levels input:checked')).toHaveValue('6');
  await expect(dialog.locator('.feel input:checked')).toHaveValue('75');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await panel.locator('#activity-chooser').selectOption('104');
  await expect(detail).toHaveAttribute('data-activity','104');
  await expect(card).toHaveCount(0);
  await expect(detail.locator('.metric-item:visible')).toHaveCount(11);
  await detail.locator('#izracun > summary').click();
  await expect(panel.locator('.gps-note')).toContainText('izostanak GPS');
  await expect(picker.locator('option:checked')).toContainText('Jutarnje trčanje');
  await panel.locator('#activity-chooser').scrollIntoViewIfNeeded();
  await panel.locator('.analysis').evaluate(el=>el.scrollIntoView({block:'start',behavior:'instant'}));
  await panel.getByRole('button',{name:'Pretraži i filtriraj'}).click();
  await panel.locator('#activity-filter').selectOption('split');
  await expect(panel.locator('#activity-chooser option')).toHaveCount(1);
  await runTab(panel,'Dionice');
  const laps=detail.locator('.lap-card:visible');
  await expect(laps.getByRole('heading',{name:'Dionice sata'})).toBeVisible();
  await expect(laps).toContainText('Zbroj dionica');
  await expect(laps.getByRole('region',{name:'Graf po broju dionice'}).locator('ol button')).toHaveCount(2);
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
  await expect(detail.locator('.lead-chart .selected,.range-bar')).toHaveCount(0);
  await detail.getByRole('group',{name:'Prikaz dionica'}).getByRole('button',{name:'Puni kilometri'}).click();
  await expect(laps.locator('tbody button')).toHaveCount(2);
  await expect(laps.locator(width===390?'.mobile-laps':'table')).toBeVisible();
  await expect(laps.locator('.mobile-laps li')).toHaveCount(2);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
  if(!await panel.locator('#activity-filter').isVisible())await panel.getByRole('button',{name:'Pretraži i filtriraj'}).click();
  await panel.locator('#activity-filter').selectOption('gps');
  await expect(detail).toHaveAttribute('data-activity','105');
  await runTab(panel,'Pregled');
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
  await runTab(panel,'Dionice');
  const laps=detail.locator('.lap-card:visible'),table=laps.locator('table'),mobile=laps.locator('.mobile-laps');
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
  await expect(detail.locator('.lead-chart .selected')).toContainText('0,80 km');
  await runTab(panel,'Dionice');
  await expect(pick).toHaveAttribute('aria-pressed','true');
  await laps.locator('button.compare').click();
  await laps.locator('button.swap').click();
  const a=laps.getByLabel('Dionica A',{exact:true});
  await expect(a).toHaveValue('1');
  await fits();

  await page.setViewportSize({width:1366,height:905});
  await expect(mobile).toBeHidden();
  await expect(table).toBeVisible();
  await expect(table.locator('thead th:visible')).toHaveCount(9);
  await expect(table.locator('tbody tr')).toHaveCount(2);
  await expect(table.locator('tbody button').first()).toHaveAttribute('aria-pressed','false');
  await expect(table.locator('tbody button').last()).toHaveAttribute('aria-pressed','true');
  await expect(a).toHaveValue('1');
  await expect(detail.locator('.range-bar')).toContainText('2,00 km');
  await detail.locator('.range-bar').getByRole('button',{name:/Pogledaj u pregledu/}).click();
  await expect(detail.locator('.lead-chart .selected')).toContainText('2,00 km');
  await runTab(panel,'Dionice');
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
  await runTab(panel,'Dionice');
  await expect(current).toHaveAttribute('aria-pressed','false');
  await expect(detail.locator('.lead-chart .selected,.range-bar')).toHaveCount(0);
  expect(errors).toEqual([]);
  expect(external).toEqual([]);
});

for(const width of [320,390,430,1366,1440]){
  test('Jedan odabir, puni Pregled i povratak s dionica na '+width,async({page})=>{
    const {panel,detail,errors,external}=await openAnalysis(page,width,true,async()=>{
      await page.route('**/api/activities/105/conditions',r=>r.fulfill({json:conditions()}));
    });
    const picker=panel.getByRole('combobox',{name:'Odaberi trčanje',exact:true});
    const tabs=panel.getByRole('tablist');
    const overview=tabs.getByRole('tab',{name:'Pregled',exact:true});
    const laps=tabs.getByRole('tab',{name:'Dionice',exact:true});
    await expect(picker).toHaveCount(1);
    await expect(picker).toBeInViewport();
    await expect(picker.locator('option:checked')).toContainText('16:00');
    await expect(picker.locator('option[value="104"]')).toContainText('09:00');
    await expect(tabs.getByRole('tab')).toHaveText(['Pregled','Dionice','Pokazatelji','Usporedba']);
    await expect(overview).toHaveAttribute('aria-selected','true');
    await expect(laps).toBeInViewport();
    const values=detail.locator('.metric-item:visible');
    await expect(values).toHaveCount(11);
    for(let i=0;i<4;i++)await expect(values.nth(i)).toBeInViewport();
    await expect(panel.locator('.analysis-help,.bridge-heading')).toHaveCount(0);
    const fits=()=>expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
    await fits();
    await expect.poll(()=>panel.locator('.analysis').evaluate(el=>el.getBoundingClientRect().height/innerHeight)).toBeLessThanOrEqual(width<600?3:2);
    await picker.selectOption('104');
    await expect(detail).toHaveAttribute('data-activity','104');
    await expect(laps).toBeInViewport();
    await laps.click();
    const rows=detail.locator('.lap-card:visible');
    await expect(rows.getByRole('heading',{name:'Dionice sata'})).toBeVisible();
    if(width<600)await expect(rows.locator('.mobile-laps li')).toHaveCount(2);
    else await expect(rows.locator('thead th:visible')).toHaveCount(9);
    await fits();
    await laps.press('ArrowRight');
    const metrics=tabs.getByRole('tab',{name:'Pokazatelji',exact:true});
    await expect(metrics).toBeFocused();
    await expect(metrics).toHaveAttribute('aria-selected','true');
    await fits();
    await metrics.press('End');
    const compare=tabs.getByRole('tab',{name:'Usporedba',exact:true});
    await expect(compare).toBeFocused();
    await fits();
    await compare.press('Home');
    await expect(overview).toBeFocused();
    await expect(picker).toHaveValue('104');
    await expect(detail.locator('.map-card')).toHaveCount(0);
    expect(errors).toEqual([]);
    expect(external).toEqual([]);
  });
}

test('Kasni odgovor starijeg dana ne prepisuje noviji odabir, a prazan dan ostavlja birač',async({page})=>{
  const {panel,detail,calls,errors}=await openAnalysis(page,390,true);
  const old='2026-10-28',empty='2026-10-29';
  const dateInput=panel.getByLabel('Datum pregleda',{exact:true});
  const picker=panel.getByRole('combobox',{name:'Odaberi trčanje',exact:true});
  let unblock!:()=>void;
  const blocked=new Promise<void>(resolve=>{unblock=resolve});
  let started!:()=>void;
  const seen=new Promise<void>(resolve=>{started=resolve});
  await page.route('**/api/dashboard?**',r=>{
    const d=new URL(r.request().url()).searchParams.get('date');
    if(d===date)return r.fallback();
    return r.fulfill({json:dashboardPayload(d!)});
  });
  await page.route('**/api/analytics/training-nutrition?**',async r=>{
    const d=new URL(r.request().url()).searchParams.get('day');
    if(d===date)return r.fallback();
    if(d===old){started();await blocked}
    await r.fulfill({json:{ok:true,date:d,start:'2026-10-20',windowDays:7,food:{...food,date:'2026-10-27'},context,
      workouts:[],coverage:{completeDays:7,expectedDays:7,selectedDayComplete:true}}}).catch(()=>{});
  });
  // WebKit commits a keyboard-edited native date when the control loses focus.
  await dateInput.fill(old);
  await dateInput.blur();
  await seen;
  await dateInput.fill(empty);
  await dateInput.blur();
  await expect(panel).toContainText('Nema evidentiranog trčanja');
  await expect(detail).toHaveCount(0);
  await panel.getByRole('button',{name:'Vrati se na danas'}).click();
  await expect(detail).toHaveAttribute('data-activity','105');
  await picker.selectOption('104');
  await expect(detail).toHaveAttribute('data-activity','104');
  unblock();
  await runTab(panel,'Dionice');
  await expect(dateInput).toHaveValue(date);
  await expect(picker).toHaveValue('104');
  await expect(detail.locator('.lap-card:visible')).toContainText('Dionice sata');
  expect(calls.saves).toBe(0);
  expect(errors).toEqual([]);
});

const phases=['warmup','work','rest','recovery','work','cooldown'];
const watchLaps=phases.map((kind,i)=>({
  kind,distanceMeters:[300,500,100,100,500,500][i],durationSeconds:[99,120,60,50,125,146][i],
  avgHeartRate:130+i*5,power:240+i*10,elevationGain:null
}));
const watchWork=[1,4].map((i,n)=>{
  const {durationSeconds:seconds,avgHeartRate:pulse}=watchLaps[i];
  const startMeters=n?1000:300;
  return {startMeters,endMeters:startMeters+500,seconds,pulse,pace:seconds*2,target:null};
});
function archivedRun(indoor=false){
  return {ok:true,profile,review:{watchRpe:null,watchFeel:null,manualRpe:null,manualFeel:null},run:{
    ...runs[0],type:indoor?'treadmill_running':'running',indoor,
    s:{distanceMeters:2000,durationSeconds:600,elapsedSeconds:600,avgHeartRate:140},
    zones:[],period:null,bins:[],km:[],path:[],hill:{},weather:{},laps:watchLaps,watchWork
  }};
}

test('Vrste dionica i potvrđeni radni intervali na traci, uz sačuvane izvorne dionice',async({page})=>{
  const {panel,detail,errors}=await openAnalysis(page,390,false,async()=>{
    await page.route('**/api/analytics/run-insights/105?**',r=>r.fulfill({json:archivedRun(true)}));
  },true);
  await runTab(panel,'Dionice');
  const card=detail.locator('.lap-card:visible');
  for(const width of [390,320,850,1366]){
    await page.setViewportSize({width,height:905});
    const kinds=card.locator('.kind:visible');
    await expect(kinds).toHaveText(['Zagrijavanje','Rad','Odmor','Oporavak','Rad','Rastrčavanje']);
    await expect.poll(()=>card.evaluate(el=>[el,...el.querySelectorAll('.gap,.mobile-laps li')].every(node=>node.scrollWidth<=node.clientWidth+1))).toBe(true);
  }
  await detail.getByRole('button',{name:'Radni intervali',exact:true}).click();
  await expect(card).toContainText('Prema potvrđenim dionicama sata');
  const rows=card.locator('tbody tr:visible');
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText('4:00');
  await expect(rows.last()).toContainText('4:10');
  await rows.last().getByRole('button').click();
  await expect(detail.locator('.lead-chart .selected')).toContainText('1,00 – 1,50 km');
  await runTab(panel,'Dionice');
  await detail.getByRole('button',{name:'Dionice sata',exact:true}).click();
  await expect(rows).toHaveCount(6);
  await expect(rows.nth(4).getByRole('button')).toHaveAttribute('aria-pressed','true');
  expect(errors).toEqual([]);
});

test('Vrijeme oporavka nakon vježbe zaokružuje sate i razlikuje nulu od izostanka podatka',async({page})=>{
  const cases=[{hours:0,label:'0'},{hours:24,label:'24'},{hours:26.6,label:'27'},{hours:null,label:'—'}];
  let i=0;
  const {panel,detail,errors}=await openAnalysis(page,320,false,async()=>{
    await page.route('**/api/analytics/run-insights/105?**',r=>{
      const {run,...meta}=archivedRun();
      return r.fulfill({json:{...meta,run:{...run,s:{...run.s,recoveryHours:cases[i].hours}}}});
    });
  });
  const picker=panel.locator('#activity-chooser');
  const recovery=detail.locator('[data-field=recoveryHours]');
  for(i=0;i<cases.length;i++){
    if(i){
      await picker.selectOption('104');
      await expect(detail).toHaveAttribute('data-activity','104');
      await picker.selectOption('105');
      await expect(detail).toHaveAttribute('data-activity','105');
    }
    await expect(recovery.locator('strong')).toHaveText(cases[i].label);
    await expect(recovery.locator('.recovery-source')).toHaveText(cases[i].hours===null?'Nedostupno':'Garmin · nakon vježbe');
    await expect(recovery.getByText('h',{exact:true})).toHaveCount(cases[i].hours===null?0:1);
    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
    await recovery.click();
    await expect(detail.locator('dialog[open]')).toContainText('unutar dvije minute');
    await page.keyboard.press('Escape');
  }
  expect(errors).toEqual([]);
});

test('Radni intervali prate izmjerene granice i izostavljaju oporavak',async({page})=>{
  const actual=[
    {kind:'warmup',startMeters:0,endMeters:400,seconds:140,pace:350,pulse:114},
    {kind:'active',startMeters:400,endMeters:1000,seconds:156,pace:260,pulse:155,target:260},
    {kind:'recovery',startMeters:1000,endMeters:1400,seconds:144,pace:360,pulse:139},
    {kind:'active',startMeters:1400,endMeters:2000,seconds:160,pace:800/3,pulse:164,target:260}
  ];
  const work=actual.filter(r=>r.kind==='active').map((r,i)=>({...r,number:i+1,meters:r.endMeters-r.startMeters}));
  const {panel,detail,errors}=await openAnalysis(page,1366,true,async()=>{
    await page.route('**/api/analytics/run-insights/105?**',r=>r.fulfill({json:archivedRun()}));
    await page.route('**/api/analytics/run-review?**',route=>route.fulfill({json:{
      ok:true,activityId:'105',day:date,plan:[],actual,finish:null,series:{work,trends:[],protocol:null}
    }}));
  });
  await expect(panel.locator('.summary-notes')).toContainText('1 / 2');
  await runTab(panel,'Dionice');
  await detail.getByRole('button',{name:'Radni intervali',exact:true}).click();
  const rows=detail.locator('.lap-card tbody tr:visible');
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText('4:20');
  await expect(rows.last()).toContainText('4:27');
  await expect(rows.last()).toContainText('164');
  expect(errors).toEqual([]);
});

test('Ruta i legenda prate podlogu bez obzira na temu Studija',async({page})=>{
  const {detail,errors,external}=await openAnalysis(page,390);
  const card=detail.locator('.map-card');
  await expect(detail.locator('.metric-item .jump:visible')).toHaveCount(11);
  for(const width of [320,390,1366]){
    await page.setViewportSize({width,height:900});
    await expect.poll(()=>detail.locator('.metric-item').evaluateAll(items=>items.every(el=>{
      const arrow=el.querySelector('.jump')!.getBoundingClientRect();
      const bounds=el.getBoundingClientRect();
      return arrow.width>0 && arrow.right<=bounds.right && el.scrollWidth<=el.clientWidth+1;
    }))).toBe(true);
  }
  const palettes=new Map<string,string[]>();
  for(const studio of ['dark','light']){
    if(studio==='light')await page.locator('#studio-theme').click();
    await expect(page.locator('html')).toHaveCSS('color-scheme',studio);
    for(const theme of ['dark','light']){
      await card.locator('[data-theme='+theme+']').click();
      await card.locator('[data-metric=hr]').click();
      const layer=card.locator('g[data-route-theme]');
      await expect(layer).toHaveAttribute('data-route-theme',theme);
      await expect(layer.locator('.intensity-segment').first()).toBeVisible();
      const colors=await card.evaluate(el=>{
        const stripe=el.querySelector('.route-casing')!;
        const casing=getComputedStyle(stripe).stroke;
        const swatches=[...el.querySelectorAll('.swatches i')].map(e=>getComputedStyle(e).backgroundColor);
        const track=[...el.querySelectorAll('.intensity-segment')].map(e=>getComputedStyle(e).stroke);
        const light=(rgb:string)=>rgb.match(/\d+/g)!.slice(0,3).reduce((sum,v,i)=>{
          const c=Number(v)/255;
          return sum+(.04045>=c?c/12.92:((c+.055)/1.055)**2.4)*[.2126,.7152,.0722][i];
        },0);
        const contrasts=swatches.map(color=>{
          const [a,b]=[light(color),light(casing)].sort((x,y)=>y-x);
          return (a+.05)/(b+.05);
        });
        return {casing,swatches,track:[...new Set(track)],contrasts};
      });
      expect(colors.casing).toBe(theme==='dark'?'rgb(9, 24, 32)':'rgb(255, 254, 250)');
      expect(colors.swatches).toHaveLength(5);
      expect(Math.min(...colors.contrasts)).toBeGreaterThanOrEqual(3);
      expect(colors.track.every(color=>colors.swatches.includes(color))).toBe(true);
      if(studio==='dark')palettes.set(theme,colors.swatches);
      else expect(colors.swatches).toEqual(palettes.get(theme));
    }
  }
  expect(palettes.get('dark')).not.toEqual(palettes.get('light'));
  expect(errors).toEqual([]);expect(external).toEqual([]);
});

for(const width of [320,1366])test('Vjetar prati smjer i kilometar u sva četiri prikaza karte · '+width,async({page},info)=>{
  let conditionsReads=0;
  const {detail,errors,external}=await openAnalysis(page,width,false,async()=>{
    await page.route('**/api/activities/105/conditions',r=>{
      conditionsReads++;
      return r.fulfill({json:conditions()});
    });
  });
  const map=detail.locator('.map-card'),slider=map.locator('#gps-time');
  const wind=map.locator('[data-route-wind]');
  const seek=async(time:number)=>slider.evaluate((e:HTMLInputElement,t)=>{
    e.value=String(t);e.dispatchEvent(new Event('input',{bubbles:true}));
  },time);
  await expect(wind).toBeVisible();
  for(const mode of ['route','hr','pace','power']){
    await map.locator('[data-metric='+mode+']').click();
    await seek(225);
    await expect(wind).toContainText('U prsa');
    await expect(map.locator('[data-wind-km="1"]')).toContainText('u prsa 8,3 km/h');
    await expect(slider).toHaveAttribute('aria-valuetext',/vjetar u prsa/);
    await seek(555);
    await expect(wind).toContainText('U leđa');
    await expect(map.locator('[data-wind-km="2"]')).toContainText('u leđa 4,5 km/h');
    await expect(slider).toHaveAttribute('aria-valuetext',/vjetar u leđa/);
    const arrow=wind.locator('svg path');
    await expect(arrow).toHaveAttribute('transform',/rotate/);
    const arrowBox=await wind.boundingBox(),tools=await map.locator('.tools').boundingBox();
    expect(arrowBox!.x+arrowBox!.width).toBeLessThan(tools!.x);
    expect(await map.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
  }
  await map.getByRole('button',{name:'Povećaj kartu'}).click();
  await map.locator('[data-theme=light]').click();
  await seek(225);
  await expect(wind).toContainText('U prsa');
  await map.getByRole('button',{name:'Približi kartu'}).click();
  await expect(wind).toBeVisible();
  await map.getByRole('button',{name:'Prikaži cijelu rutu'}).click();
  await map.getByRole('button',{name:'Smanji kartu'}).click();
  await expect(map.locator('.route-map')).toBeVisible();
  await map.screenshot({path:info.outputPath('route-wind.png'),animations:'disabled'});
  expect(conditionsReads).toBe(1);
  expect([...errors,...external]).toEqual([]);
});

test('Bez lokalnog vjetra karta ne izmišlja strelicu',async({page})=>{
  const {detail}=await openAnalysis(page,390,false,async()=>{
    await page.route('**/api/activities/105/conditions',r=>r.fulfill({status:503,json:{ok:false}}));
  });
  await expect(detail.locator('.map-card #gps-time')).toBeVisible();
  await expect(detail.locator('[data-route-wind]')).toHaveCount(0);
});

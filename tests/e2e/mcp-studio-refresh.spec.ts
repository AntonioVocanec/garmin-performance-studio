import {test, expect, type Page} from '@playwright/test';
import {mockDashboardApi, dashboardPayload} from './fixtures';

test.use({serviceWorkers:'block',reducedMotion:'reduce'});
const day='2026-12-25';

async function setup(page:Page) {
  await page.clock.setFixedTime(new Date(day+'T13:00:00Z'));
  await mockDashboardApi(page);
  let revision=1, failing=false;
  const checks:string[]=[], reads:string[]=[], hints:string[]=[], posts:string[]=[];
  const headers=()=>({'X-Studio-Revision':revision+'/0/'+revision});
  page.on('request',req=>{
    const url=new URL(req.url());
    if(!url.pathname.startsWith('/api/'))return;
    if(req.method()!=='GET')posts.push(url.pathname);
    if(url.pathname!=='/api/source-refresh')reads.push(url.pathname);
  });
  await page.route('**/api/dashboard?**', r=>{
    hints.push(r.request().headers()['x-studio-tool']);
    const data=dashboardPayload(day);
    data.generatedAt=day+'T12:00:0'+revision+'Z';
    return r.fulfill({headers:headers(),json:data});
  });
  // The isolated database has no bound Garmin account. Model a successful
  // publication here. The unavailable-catalog case has its own recovery test.
  await page.route('**/api/analytics/run-catalog',r=>r.fulfill({json:{ok:true,items:[{
    id:'942',name:revision===1?'Trčanje u parku':'Intervali u parku',day,date:day+'T09:00:00',
    type:'running',indoor:false,meters:5000,bins:40,laps:5,km:5,hill:0
  }]}}));
  await page.route('**/api/analytics/user-profile',r=>{
    hints.push(r.request().headers()['x-studio-tool']);
    if(failing)return r.abort();
    return r.fulfill({headers:headers(),json:{
      revision:String(revision),personal:{birthDate:null,sex:null,heightCm:null},
      age:null,reference:null,legacyReference:null,garminAvailable:true,
      latestWeight:{source:'garmin',date:day,measuredAtMs:null,weightKg:70+revision},
      weightHistory:[],manualHistory:[],fitnessAge:{date:day,years:35,source:'garmin'}
    }});
  });
  await page.route(/\/api\/nutrition\/(diary|energy)\?/,async r=>{
    hints.push(r.request().headers()['x-studio-tool']);
    const snapshot=headers();
    const response=await r.fetch();
    await r.fulfill({response,headers:{...response.headers(),...snapshot}});
  });
  await page.route('**/api/source-refresh',r=>{
    checks.push(r.request().method()+' '+r.request().headers()['x-studio-tool']);
    return r.fulfill({headers:headers(),json:{ok:true,enabled:true,pending:false,running:false}});
  });
  const pulse=async()=>{
    await page.evaluate(()=>window.dispatchEvent(new Event('dashboard:clock-minute')));
  };
  const check=async()=>{
    const reply=page.waitForResponse('**/api/source-refresh');
    await pulse();
    expect(await (await reply).finished()).toBeNull();
    await page.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>resolve())));
  };
  return {checks,reads,hints,posts,pulse,check,fail:()=>failing=true,restore:()=>failing=false,
    next:()=>revision++,count:(path:string)=>reads.filter(v=>v==='/api/'+path).length};
}

test('open sleep follows only its own passive revision and preserves the same night during an outage',async({page})=>{
  const s=await setup(page);
  let score=73, unavailable=false;
  const modes:string[]=[];
  await page.route('**/api/analytics/sleep?**', r=>{
    const h=r.request().headers();
    modes.push(h['x-studio-tool']+'/'+h['x-studio-tool-mode']);
    if(unavailable)return r.abort();
    const version=score-72;
    return r.fulfill({headers:{'X-Studio-Revision':version+'/0/'+version},
      json:{ok:true,date:day,contract:'sleep-v1',period:1,details:{},summary:{score},
        note:'',history:[{date:day}],fetchedAt:null}});
  });
  await page.goto('/#sleep-analysis');
  const panel=page.locator('[data-sleep]'), grade=panel.locator('.night-grade');
  await expect(grade).toContainText('73');
  await s.check();
  expect(s.checks.at(-1)).toBe('GET sleep');
  const before=modes.length;
  score++;s.next();await s.check();
  await expect(grade).toContainText('74');
  expect(modes.length).toBe(before+1);
  await s.check();
  expect(modes.length).toBe(before+1);
  unavailable=true;
  s.next();score++;await s.pulse();
  await expect(panel.getByRole('status')).toContainText('ostaje');
  await expect(grade).toContainText('74');
  unavailable=false;
  await panel.getByRole('button',{name:'Pokušaj ponovno'}).click();
  await expect(grade).toContainText('75');
  expect(new Set(modes)).toEqual(new Set(['sleep/revision']));
  expect(s.posts).toEqual([]);
});

test('open profile follows Garmin measurements, protects the draft and keeps the last reading offline',async({page})=>{
  const s=await setup(page);
  await page.goto('/#user-profile');
  const root=page.locator('#user-profile-root'),weight=root.locator('.person-weight strong');
  await expect(weight).toHaveText('71');
  expect(s.hints[0]).toBe('profile');
  await s.check();expect(s.checks.at(-1)).toBe('GET profile');
  await root.getByRole('button',{name:'Dodaj mjerenje'}).click();
  const field=root.getByLabel('Masa (kg)');
  await field.fill('72.45');
  const n=s.checks.length;
  s.next();await s.check();expect(s.checks.length).toBeGreaterThan(n);
  await expect(field).toHaveValue('72.45');
  expect(s.count('analytics/user-profile')).toBe(1);
  await root.getByRole('button',{name:'Odustani'}).click();
  await expect(weight).toHaveText('72');
  expect(s.count('analytics/user-profile')).toBe(2);
  s.fail();s.next();await s.pulse();
  await expect(root.getByRole('alert')).toBeVisible();
  await expect(weight).toHaveText('72');
  s.restore();await root.getByRole('button',{name:'Pokušaj ponovno'}).click();
  await expect(weight).toHaveText('73');
  expect(s.count('dashboard')).toBe(0);
  expect(s.posts).toEqual([]);
});

test('status completion rechecks once even before the next minute, no extra refresh trigger',async({page})=>{
  await page.clock.install({time:new Date(day+'T13:00:03Z')});
  await mockDashboardApi(page);
  let revision=1,cycles=8,reads=0,checks=0,posts=0;
  const stamp=()=>({'X-Studio-Revision':revision+'/600/'+revision});
  const body=()=>({ok:true,state:'received',enabled:true,running:false,pending:false,completedCycles:cycles,registered:29});
  await page.route('**/api/dashboard?**', r=>{
    reads++;return r.fulfill({headers:stamp(),json:dashboardPayload(day)});
  });
  await page.route('**/api/source-refresh?progress=true',r=>r.fulfill({json:body()}));
  await page.route('**/api/source-refresh',r=>{
    if(r.request().method()==='POST')posts++;else checks++;
    return r.fulfill({headers:stamp(),json:body()});
  });
  await page.goto('/#training-load');
  await expect(page.locator('#dashboard-view-performance')).toHaveAttribute('data-rendered-date',day);
  await expect(page.locator('.refresh-indicator')).toHaveAttribute('data-state','idle');
  const before=reads;
  revision++;cycles++;
  await page.clock.fastForward(16000);
  await expect.poll(()=>reads).toBe(before+1);
  await expect(page.locator('#dashboard-view-performance')).toHaveAttribute('aria-busy','false');
  await page.clock.fastForward(16000);
  expect(checks).toBe(1);expect(reads).toBe(before+1);expect(posts).toBe(0);
});

test('completion during an older status read still delivers the new revision',async({page})=>{
  await page.clock.install({time:new Date(day+'T13:00:03Z')});
  await mockDashboardApi(page);
  let revision=1,reads=0,checks=0,posts=0;
  let release!:()=>void;
  const hold=new Promise<void>(resolve=>{release=resolve});
  const stamp=(wait=600)=>({'X-Studio-Revision':revision+'/'+wait+'/'+revision});
  const body=()=>({ok:true,state:'received',enabled:true,running:false,pending:false,
    completedCycles:revision,registered:29,nextScheduledAt:revision===1?null:Date.parse(day+'T13:10:00Z')/1000});
  await page.route('**/api/dashboard?**', r=>{
    reads++;return r.fulfill({headers:stamp(0),json:dashboardPayload(day)});
  });
  await page.route('**/api/source-refresh?progress=true',r=>r.fulfill({json:body()}));
  await page.route('**/api/source-refresh',async r=>{
    if(r.request().method()==='POST')posts++;
    const headers=stamp(),json=body();
    if(++checks===1)await hold;
    await r.fulfill({headers,json});
  });
  await page.goto('/#training-load');
  const view=page.locator('#dashboard-view-performance');
  await expect(view).toHaveAttribute('data-rendered-date',day);
  await expect(page.locator('.refresh-indicator')).toHaveAttribute('data-state','idle');
  const before=reads;
  await page.clock.fastForward(14000);
  await page.evaluate(()=>window.dispatchEvent(new Event('dashboard:clock-minute')));
  await expect.poll(()=>checks).toBe(1);
  revision++;
  await page.clock.fastForward(2000);
  await expect(page.locator('.refresh-indicator')).toHaveAttribute('data-state','scheduled');
  release();
  await expect.poll(()=>reads,{timeout:4000}).toBe(before+1);
  await expect(view).toHaveAttribute('aria-busy','false');
  expect(checks).toBe(2);expect(posts).toBe(0);
});

for (const [id,path] of [['training-status','training-status-history'],['endurance-score','native-performance-history'],
  ['running-tolerance','native-performance-history'],['training-readiness','training-readiness'],['hill-score','hill-history']] as const){
  test('published correction reaches the visible archive in '+id,async({page})=>{
    const s=await setup(page);
    let measure=51;
    const metric=id==='endurance-score'?'endurance':'tolerance';
    await page.route('**/api/analytics/'+path+'**',r=>{
      const days=Array.from({length:365},(_,i)=>({date:new Date(Date.parse(day)-(364-i)*86400000).toISOString().slice(0,10),score:i===364?measure:null,strength:null,endurance:null,vo2:null}));
      if(id==='hill-score')return r.fulfill({json:{ok:true,contract:'hill-dated-v1',scope:'account',initialized:true,end:day,days}});
      if(id==='training-readiness')return r.fulfill({json:{ok:true,refreshing:false,stale:false,retryAfter:0,snapshot:null,_noSourceRead:true,
        scopeAvailable:true,localMeasurements:{data:[{date:day,producer:'mcp',readings:[{timestampLocal:day+'T06:00:00',score:measure,context:'AFTER_WAKEUP_RESET'}]}]}}});
      if(id==='training-status')return r.fulfill({json:{ok:true,date:day,observations:[]}});
      return r.fulfill({json:{ok:true,metric,day,from:days[0].date,source:'garmin-connect-sdk-0.3.20-daily',scope:'garmin-account',snapshotThrough:day,
        rows:[metric==='endurance'?{date:day,score:7000+measure}:{date:day,acuteImpactLoadKm:measure,acuteToleranceKm:65}]}});
    });
    const first=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/analytics/'+path);
    await page.goto('/#'+id);
    expect(await (await first).finished()).toBeNull();
    await expect(page.locator('#dashboard-view-performance')).toHaveAttribute('data-rendered-date',day);
    await s.check();
    const before=s.count('analytics/'+path);
    measure=58;s.next();await s.check();
    await expect.poll(()=>s.count('analytics/'+path),{timeout:3200}).toBe(before+1);
    expect(s.posts).not.toContain('/api/source-refresh');
  });
}

test('published run does not erase the selected comparison or submit unfinished search text',async({page})=>{
  const s=await setup(page);
  const names:string[]=[];
  let extra=false;
  await page.route('**/api/analytics/activities?**',r=>{
    names.push(new URL(r.request().url()).searchParams.get('q')!);
    const items=['Jutarnje trčanje','Intervali u parku','Dugo trčanje'].slice(0,extra?3:2).map((name,i)=>({
      id:String(200+i),name,date:i===1?day+'T09:00:00':day,type:'running',avgHeartRate:145,distanceMeters:5000,paceSecondsPerKm:296,durationSeconds:1480,elevationGain:7
    }));
    return r.fulfill({json:{ok:true,items,total:items.length,suggestions:[]}});
  });
  await page.goto('/#running-comparison');
  const root=page.locator('#running-comparison');
  await expect(root.locator('label[for=compare-run-200]')).toContainText('25.12.2026. · Jutarnje trčanje');
  await expect(root.locator('label[for=compare-run-201]')).toContainText('25.12.2026. · 09:00 · Intervali u parku');
  await root.locator('#compare-run-200').check();
  await root.getByLabel('Referentno razdoblje').selectOption('28');
  await root.getByLabel('Naziv trčanja').fill('Nedovršena pretraga');
  await s.check();extra=true;s.next();await s.check();
  await expect(root.getByText('Dugo trčanje',{exact:false}).first()).toBeVisible();
  await expect(root.locator('#compare-run-200')).toBeChecked();
  await expect(root.getByLabel('Referentno razdoblje')).toHaveValue('28');
  await expect(root.getByLabel('Naziv trčanja')).toHaveValue('Nedovršena pretraga');
  expect(names.every(q=>q==='')).toBeTruthy();
});

const routes:Record<string,string>={
  'overview-today':'overview','training-load':'training','performance-plan':'training',
  'gear-overview':'profile','activity-details':'activity','run-analysis':'activity',
  'training-status':'training','vo2-max':'vo2','endurance-score':'endurance',
  'running-tolerance':'tolerance','load-focus':'training','running-economy':'economy',
  'hill-score':'hill','my-performance':'training','running-comparison':'activity',
  'training-trends':'profile','training-readiness':'readiness','health-status':'health',
  'pulse-ox-acclimation':'health','ecg-exams':'ecg','nutrition-overview':'nutrition','nutrition-trends':'nutrition'
};
for(const [id,tool] of Object.entries(routes)){
  test('passive same-day publication updates '+id,async({page})=>{
    const s=await setup(page);
    const nutrition=tool==='nutrition';
    // A request alone doesn't prove the diary and the energy data arrived.
    const delivered=(revision:string)=>Promise.all((nutrition?['diary','energy']:[]).map(async part=>{
      const response=await page.waitForResponse(r=>r.request().method()==='GET'&&
        r.url().includes('/api/nutrition/'+part+'?')&&r.headers()['x-studio-revision']===revision);
      expect(response.ok()).toBe(true);
      expect(await response.finished()).toBeNull();
    }));
    const ready=delivered('1/0/1');
    await page.goto('/#'+id);
    await ready;
    const view=nutrition?'nutrition':tool==='overview'?'overview':'performance';
    await expect(page.locator('main.shell')).toHaveAttribute('data-active-view',view);
    const count=()=>nutrition?s.count('nutrition/diary')+s.count('nutrition/energy'):s.count('dashboard');
    await expect.poll(count,{timeout:3500}).toBeGreaterThan(0);
    if(!nutrition)await expect(page.locator('#dashboard-view-'+view)).toHaveAttribute('data-rendered-date',day);
    await page.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
    // Wait for delivery, not only interception. In WebKit a second tick can
    // otherwise run while the old status read is still coalescing requests.
    await s.check();
    expect(s.checks.at(-1)).toBe('GET '+tool);
    const detail=id==='my-performance'?'analytics/run-performance':id==='running-comparison'?'analytics/activities':null;
    if(detail)await expect.poll(()=>s.count(detail)).toBeGreaterThan(0);
    const catalog=page.locator('#activity-chooser option[value="942"]');
    if(id==='run-analysis')await expect(catalog).toContainText('Trčanje u parku');
    const prior=count(), beforeDetail=detail?s.count(detail):0;
    await page.evaluate(()=>{window.addEventListener('analytics:dashboard',()=>document.body.dataset.readNew='1',{once:true})});
    const updated=delivered('2/0/2');
    s.next();await s.pulse();
    await expect.poll(count,{timeout:3500}).toBeGreaterThan(prior);
    await updated;
    if(!nutrition)await expect(page.locator('body')).toHaveAttribute('data-read-new','1',{timeout:3500});
    if(detail)await expect.poll(()=>s.count(detail),{timeout:3500}).toBeGreaterThan(beforeDetail);
    if(id==='run-analysis')await expect(catalog).toContainText('Intervali u parku');
    expect(s.hints[0]).toBe(tool);
    expect(s.posts).not.toContain('/api/source-refresh');
    await expect(page.locator('#date')).toHaveValue(day);
  });
}

for(const id of ['blood-labs','nutrition-recipes','nutrition-ai-recipes','nutrition-catalog',
  'nutrition-catalog-supplements','nutrition-consumption','nutrition-inventory-history']){
  test('local-only view ignores Garmin changes '+id,async({page})=>{
    const s=await setup(page);
    await page.goto('/#overview-today');
    await expect(page.locator('#dashboard-view-overview')).toHaveAttribute('data-rendered-date',day);
    await page.evaluate(id=>{location.hash=id},id);
    await expect(page.locator('main.shell')).toHaveAttribute('data-active-view',id==='blood-labs'?'lab':'nutrition');
    const before=s.checks.length;
    s.next();await s.pulse();
    await page.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
    expect(s.checks.length).toBe(before);
    expect(s.posts).not.toContain('/api/source-refresh');
  });
}

import {test, expect, type Page} from '@playwright/test';
import {readFile} from 'node:fs/promises';
import {dashboardPayload,mockDashboardApi} from './fixtures';

export const shift=(day:string,n:number)=>new Date(Date.parse(day)+n*86400000).toISOString().slice(0,10);
export const summaryKey='performance-studio.training.summary.v1';
export const mainKey='performance-studio.overview.v1.layout';
export const day='2026-12-19';
export function portalData(d:string,mode='normal') {
  const p=dashboardPayload(d);
  const t=p.normalized.training;
  const seconds=mode==='tie'?[600,600,0,0,0]:mode==='missing'?[0,0,0,0,0]:[2700,900,450,300,150];
  Object.assign(t,{runCount7d:5,heartRateZones7d:seconds.map((seconds,i)=>({zone:i+1,seconds}))});
  Object.assign(p.normalized.garminTraining.trainingStatus,{date:d,feedback:'PRODUCTIVE',acuteLoad:612,chronicLoad:680,
    loadRatio:.9,chronicLoadMin:525,chronicLoadMax:850});
  p.normalized.garminTraining.loadFocus={date:d,feedback:'AEROBIC_HIGH_SHORTAGE',bands:{
    aerobicLow:{load:512,targetMin:400,targetMax:600},aerobicHigh:{load:306,targetMin:400,targetMax:600},
    anaerobic:{load:98,targetMin:80,targetMax:130}
  }};
  Object.assign(p.normalized.garminTraining,{runningTolerance:{date:d,usedPercent:74,acuteImpactLoadKm:37,acuteToleranceKm:50,status:'within'},
    enduranceScore:{date:d,score:5680,classification:{label:'Dobra izdržljivost'},history:[]}});
  return p;
}
export function archiveData(d:string,mode='normal'){
  const kms=[8,7.6,0,9,6,0,12,39.3];
  const loads=[100,90,43,110,75,0,120,500];
  const activities=kms.flatMap((km,i)=>km>0||loads[i]>0?[{date:shift(d,-i),name:km?'Lagano trčanje':'Bicikl',
    id:String(1090+i),isRun:km>0,isSauna:false,trainingLoad:loads[i],distanceMeters:km*1000,type:km?'running':'cycling',durationSeconds:48*60}]:[]);
  activities.push({date:d,name:'Sauna',id:'45000',isRun:false,isSauna:true,trainingLoad:150,distanceMeters:0,type:'other',durationSeconds:20*60});
  return {ok:true,date:d,activities,coverage:Object.fromEntries(Array.from({length:90},(_,i)=>[shift(d,-i),mode!=='missing'||i!==6])),
    history:Array.from({length:9},(_,i)=>({date:shift(d,-i),acuteLoad:612-i*13,chronicLoad:680-i*8}))};
}
export async function stubPortal(page:Page, getMode=()=> 'normal', failArchive=()=>false){
  await page.route('**/api/**',r=>r.fulfill({status:404}));
  await mockDashboardApi(page);
  await page.clock.setFixedTime(new Date(day+'T12:00:00+01:00'));
  await page.route('**/api/dashboard**',r=>{
    const d=new URL(r.request().url()).searchParams.get('date')||day;
    return r.fulfill({json:portalData(d,getMode())});
  });
  await page.route('**/api/analytics/training-log?*',r=>{
    const d=new URL(r.request().url()).searchParams.get('day')||day;
    return failArchive()?r.fulfill({status:503,json:{ok:false}}):r.fulfill({json:archiveData(d,getMode())});
  });
  await page.route('**/api/analytics/training-status-history?*',r=>{
    const d=new URL(r.request().url()).searchParams.get('day')||day;
    return r.fulfill({json:{ok:true,date:d,observations:[{date:shift(d,-3),code:'PEAKING'}]}});
  });
}
test.use({serviceWorkers:'block',reducedMotion:'reduce'});
for(const width of [320,390,1366])test('Concept B real seven-day summary and one status at '+width,async({page})=>{
  await page.setViewportSize({width,height:1100});
  await stubPortal(page);
  const errors:string[]=[];
  page.on('pageerror',err=>errors.push(err.message));
  await page.goto('/#training-load');
  const portal=page.locator('#ps-summary');
  await expect(portal.getByRole('heading',{name:'Sažetak',exact:true})).toBeVisible();
  await expect(page.locator('.quick-nav [href="#training-load"]')).toHaveText('Sažetak');
  await expect(page.locator('#ps-training-load-menu')).toHaveCount(0);
  await expect(portal.locator('.ps-km strong')).toHaveText('42,6 km');
  await expect(portal.locator('.ps-load strong')).toHaveText('538 bod.');
  await expect(portal.locator('.ps-runs strong')).toHaveText('5');
  await expect(portal.locator('.load-summary-week-note')).toContainText('+8,4 % kilometara');
  await expect(portal.locator('.load-summary-spark .week-line')).toHaveAttribute('d',/M.+L/);
  await expect(portal.locator('#garmin-training-status')).toHaveText('Produktivan');
  await expect(portal.getByText('Produktivan',{exact:true})).toHaveCount(1);
  await expect(portal.locator('#garmin-acute-load')).toHaveText('612');
  await expect(portal.locator('#garmin-chronic-range')).toHaveText('525–850');
  await expect(portal.locator('#load-focus-summary-feedback')).toHaveCSS('color','rgb(255, 175, 100)');
  await expect(portal.locator('#running-tolerance-summary')).toContainText('74% tolerancije');
  await expect(portal.locator('#endurance-score-summary')).toContainText(/5\D?680/);
  await expect(portal.locator('#training-load-vo2')).toContainText('59,6');
  await expect(portal.locator('.load-summary-disclosure[open]')).toHaveCount(0);
  await expect(portal.locator('[data-ps-series], #training-load-trend')).toHaveCount(0);
  await expect(portal.locator('.load-summary-spark')).toHaveAttribute('aria-label','Dnevni kilometri trčanja za zadnjih sedam dana');
  const geometry=await portal.evaluate(el=>{
    const b=(sel:string)=>el.querySelector(sel)!.getBoundingClientRect();
    return {week:b('#training-load-essentials').top,status:b('#training-load-status').top,
      narrow:b('#load-focus-summary').left===b('#running-tolerance-summary').left,
      fits:el.scrollWidth<=el.clientWidth+1&&document.documentElement.scrollWidth<=innerWidth+1};
  });
  expect(geometry.fits&&geometry.week<geometry.status&&geometry.narrow===(width<700)).toBe(true);
  if(process.env.GPS_TRAINING_PORTAL_PREVIEW==='1' && width!==320){
    await page.setViewportSize({width,height:1740});
    await portal.screenshot({path:'tmp/training-load-concept-B-'+width+'.png',animations:'disabled'});
    await page.setViewportSize({width,height:1100});
  }
  await portal.locator('#training-load-zones > summary').click();
  await expect(portal.locator('#zone-dominant')).toContainText('60 % u zoni 1');
  await expect(portal.locator('#zone-aerobic-insight')).toBeVisible();
  await expect(portal.locator('.zone-time')).toHaveText(['45 min','15 min','7 min','5 min','2 min']);
  await portal.getByRole('link',{name:'Detalji za Training Status'}).click();
  await expect(page).toHaveURL(/#training-status$/);
  await expect(page.locator('#date')).toHaveValue(day);
  await expect(page.locator('#training-status').getByRole('button',{name:'365 dana'})).toBeVisible();
  await expect(portal).toBeHidden();
  expect(errors).toEqual([]);
});

test('portal controls persist only here; useful deep links can temporarily reveal a hidden section; reset works',async({page})=>{
  await page.setViewportSize({width:390,height:850});
  await page.addInitScript(key=>{if(localStorage.getItem(key)===null)localStorage.setItem(key,'{"collapsed":[]}');},mainKey);
  await stubPortal(page);
  await page.goto('/#training-load');
  const sourceBefore=await page.evaluate(key=>localStorage.getItem(key),mainKey);
  const portal=page.locator('#ps-summary');
  await portal.getByRole('button',{name:'Proširi',exact:true}).click();
  await expect(portal.locator('.load-summary-disclosure[open]')).toHaveCount(3);
  await portal.getByRole('button',{name:'Prilagodi',exact:true}).click();
  await expect(portal.getByRole('tab',{name:'Pokazatelji'})).toBeFocused();
  await portal.getByRole('checkbox',{name:'Load Focus',exact:true}).uncheck();
  await expect(portal.locator('#load-focus-summary')).toBeHidden();
  await portal.getByRole('tab',{name:'Pokazatelji'}).press('ArrowRight');
  await expect(portal.getByRole('tab',{name:'Prikaz'})).toBeFocused();
  await portal.getByRole('radio',{name:'Sažeti raspored'}).check();
  await expect(portal.locator('.load-summary-disclosure[open]')).toHaveCount(0);
  await portal.getByRole('tab',{name:'Odjeljci'}).click();
  await portal.getByRole('checkbox',{name:'Vrijeme u HR zonama'}).uncheck();
  await expect(portal.locator('#training-load-zones')).toBeHidden();
  await portal.getByRole('button',{name:'Gotovo',exact:true}).click();
  await expect(portal.getByRole('button',{name:'Prilagodi',exact:true})).toBeFocused();
  await page.reload();
  await expect(portal.locator('#training-load-zones')).toBeHidden();
  await expect(portal.locator('#load-focus-summary')).toBeHidden();
  const original=await page.locator('#date').inputValue();
  await page.evaluate(()=>location.hash='load-focus-summary');
  const compact=portal.locator('#load-focus-summary');
  await expect(compact).toBeVisible();
  await expect.poll(()=>compact.evaluate(el=>{
    const viewport=document.getElementById('app-content')!.getBoundingClientRect();
    const bound=el.getBoundingClientRect();
    return bound.top>=viewport.top-2&&bound.top<viewport.bottom-10;
  })).toBe(true);
  await compact.getByRole('link',{name:'Detalji za Load Focus'}).click();
  await expect(page).toHaveURL(/#load-focus$/);
  await expect(page.locator('#date')).toHaveValue(original);
  await page.goBack();
  await expect(page).toHaveURL(/#load-focus-summary$/);
  await expect(compact).toBeVisible();
  await page.evaluate(()=>location.hash='training-load-zones');
  await expect(portal.locator('#training-load-zones')).toHaveAttribute('open','');
  await expect(compact).toBeHidden();
  await portal.getByRole('button',{name:'Prilagodi',exact:true}).click();
  await portal.getByRole('button',{name:'Vrati zadano',exact:true}).click();
  await expect(portal.locator('#training-load-zones')).toBeVisible();
  await expect(compact).toBeVisible();
  await expect(portal.locator('.load-summary-disclosure[open]')).toHaveCount(0);
  expect(await page.evaluate(k=>JSON.parse(localStorage.getItem(k)!),summaryKey)).toEqual({version:1,expanded:false,hidden:[]});
  await page.locator('#dashboard-tab-overview').click();
  await expect(page.locator('#overview-today')).toBeVisible();
  await expect(portal).toBeHidden();
  expect(await page.evaluate(key=>localStorage.getItem(key),mainKey)).toBe(sourceBefore);
});

test('weekly volume, ratios, zones and gaps remain in Sažetak without the full trend',async({page})=>{
  await page.setViewportSize({width:390,height:900});
  let mode='normal';
  await stubPortal(page,()=>mode);
  await page.goto('/#training-load-volume');
  const portal=page.locator('#ps-summary');
  await expect(portal.locator('#training-load-volume')).toHaveAttribute('open','');
  await expect(portal.locator('#weekly-volume-title')).toContainText('Napredak aktivnosti');
  await expect(portal.locator('#volume-chart .tl-plot svg')).toBeVisible();
  await portal.locator('#training-load-ratios > summary').click();
  await expect(portal.locator('#load-ring')).toBeVisible();
  await expect(portal.locator('#aerobic-effect')).toBeVisible();
  await expect(portal.locator('.ps-csv,[data-ps-series]')).toHaveCount(0);
  await portal.locator('#training-load-zones > summary').click();
  mode='tie';
  await page.locator('#ps-prev').click();
  await expect(portal.locator('#zone-dominant')).toContainText('Po 50 % u zonama 1 i 2');
  mode='missing';
  await page.locator('#ps-prev').click();
  await expect(portal.locator('#zone-aerobic-insight')).toBeHidden();
  await expect(portal.locator('#zone-dominant')).toBeHidden();
  await expect(portal.locator('.ps-km strong')).toHaveText('—');
  await expect(portal.locator('.ps-load strong')).toHaveText('—');
});

for(const width of [320,390,1366])test('one collapsed Trendovi entry retains modes, range, CSV and old anchor at '+width,async({page})=>{
  await page.setViewportSize({width,height:900});
  await stubPortal(page);
  await page.addInitScript(key=>{
    if(localStorage.getItem(key)===null)localStorage.setItem(key,JSON.stringify({version:1,expanded:true,hidden:['trend','zones']}));
  },summaryKey);
  await page.goto('/#training-trends');
  const trend=page.locator('#daily-training-data');
  await expect(page.locator('#training-trends')).toBeVisible();
  await expect(trend).toBeVisible();
  await expect(trend).not.toHaveAttribute('open','');
  await expect(page.locator('#ps-summary')).toBeHidden();
  expect(await page.evaluate(k=>JSON.parse(localStorage.getItem(k)!),summaryKey)).toEqual({version:1,expanded:true,hidden:['zones']});
  await trend.locator('summary').first().click();
  const date=await page.locator('#date').inputValue();
  const modes=[['Garmin',28,'Garmin-garmin','"Akutno";"Kronično"','"612";"680"'],
    ['Dnevni load',7,'Aktivnosti-load','"Opterećenje"','"100"'],
    ['Trčanje',90,'Aktivnosti-km','"Kilometri trčanja"','"8"']] as const;
  await trend.getByText('Tablica mjerenja').click();
  for(const [mode,count,title,header,last] of modes){
    await trend.getByRole('button',{name:mode,exact:true}).click();
    await trend.getByRole('button',{name:count+' dana',exact:true}).click();
    const table=trend.locator('.ps-measures');
    if(await table.getAttribute('open')===null)await trend.getByText('Tablica mjerenja').click();
    await expect(trend.locator('tbody > tr')).toHaveCount(count);
    const pending=page.waitForEvent('download');
    await trend.getByRole('button',{name:'Preuzmi prikazani graf kao CSV'}).click();
    const exported=await pending;
    expect(exported.suggestedFilename()).toBe(title+'-'+date+'-'+count+'d.csv');
    const data=await readFile((await exported.path())!,'utf8');
    const lines=data.replace(/^\uFEFF/,'').split('\r\n');
    expect(lines).toHaveLength(count+1);
    expect(lines[0]).toBe('"Datum";'+header);
    expect(lines[1]).toMatch(new RegExp('^"'+shift(date,1-count)+'";'));
    expect(lines.at(-1)).toBe('"'+date+'";'+last);
    if(mode==='Garmin')expect(lines[1]).toBe('"'+shift(date,-27)+'";"";""');
    if(mode==='Dnevni load')expect(lines[2]).toBe('"'+shift(date,-5)+'";"0"');
    if(mode==='Trčanje')expect(lines.at(-2)).toBe('"'+shift(date,-1)+'";"7,6"');
  }
  expect(await trend.locator('.ps-measures > div').evaluate(el=>getComputedStyle(el).overflowY)).not.toMatch(/auto|scroll/);
  expect(await trend.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
  await page.locator('#ps-prev').click();
  await expect(page.locator('#date')).not.toHaveValue(date);
  await expect(trend.getByRole('button',{name:'90 dana',exact:true})).toHaveAttribute('aria-pressed','true');
  await expect(trend.getByRole('button',{name:'Trčanje',exact:true})).toHaveAttribute('aria-pressed','true');
  const selected=await page.locator('#date').inputValue();
  await page.evaluate(()=>location.hash='training-load');
  const portal=page.locator('#ps-summary');
  await portal.getByRole('button',{name:'Prilagodi',exact:true}).click();
  await portal.getByRole('tab',{name:'Odjeljci'}).click();
  await expect(portal.getByRole('checkbox',{name:'Trend opterećenja'})).toHaveCount(0);
  await page.evaluate(()=>location.hash='training-load-trend');
  await expect(page).toHaveURL(/#daily-training-data$/);
  await expect(trend).toHaveAttribute('open','');
  await expect(trend).toBeVisible();
  await expect(page.locator('#date')).toHaveValue(selected);
});

test('invalid saved preferences and unavailable archive do not hide trustworthy native status or links',async({page})=>{
  await page.addInitScript(k=>localStorage.setItem(k,JSON.stringify({version:1,expanded:'true',hidden:['unknown',null,42,'unknown']})),summaryKey);
  let unavailable=true;
  await stubPortal(page,()=> 'normal',()=>unavailable);
  await page.goto('/#training-load');
  const portal=page.locator('#ps-summary');
  await expect(portal.locator('#garmin-training-status')).toHaveText('Produktivan');
  await expect(portal.locator('.ps-verify')).toContainText('Arhiva nije učitana');
  await expect(portal.locator('.load-summary-week-note')).toContainText('nisu dostupni bez provjerene arhive');
  for(const name of ['km','runs','load']){
    const value=portal.locator('.ps-'+name+' strong');
    await expect(value).toBeVisible();
    await expect(value).toHaveText('—');
  }
  await expect(portal.locator('.load-summary-disclosure[open]')).toHaveCount(0);
  await expect(portal.getByRole('link',{name:'Detalji za Load Focus'})).toBeVisible();
  await expect(portal.getByRole('link',{name:'Runna plan'})).toBeVisible();
  unavailable=false;
  await portal.locator('.ps-verify').getByRole('button',{name:'Pokušaj ponovno'}).click();
  await expect(portal.locator('.ps-verify')).toHaveCount(0);
  await expect(portal.locator('.ps-km strong')).toHaveText('42,6 km');
  await expect(portal.locator('.ps-load strong')).toHaveText('538 bod.');
  await expect(portal.locator('.ps-runs strong')).toHaveText('5');
});


test('native Training Status labels only its own valid date and never leaks a future record',async({page})=>{
  await stubPortal(page);
  let mode='previous';
  await page.route('**/api/dashboard**',r=>{
    const d=new URL(r.request().url()).searchParams.get('date')||day;
    const p=portalData(d);
    const status=p.normalized.garminTraining.trainingStatus;
    Object.assign(status,{date:mode==='previous'?shift(d,-3):mode==='future'?shift(d,1):null,feedback:'PEAKING'});
    return r.fulfill({json:p});
  });
  await page.goto('/#training-load');
  const current=page.locator('#training-load-status');
  await expect(current.locator('#garmin-training-status')).toHaveText('Vrhunska forma');
  await expect(current.locator('#garmin-training-status-date')).toContainText('Zadnji Garminov zapis');
  await expect(current.locator('#garmin-training-status')).toHaveCSS('color','rgb(207, 183, 255)');
  mode='future';
  await page.locator('#ps-prev').click();
  await expect(current.locator('#garmin-acwr')).toHaveText('—');
  await expect(current.locator('#garmin-training-status')).toHaveAttribute('data-code','MISSING');
  await expect(current.locator('#garmin-training-sport')).toContainText('nema potvrđenog statusa');
  mode='undated';
  await page.locator('#ps-prev').click();
  await expect(current.locator('#garmin-training-sport')).toHaveText('Garmin nije naveo datum zapisa.');
  await expect(current.locator('#garmin-acute-load')).toHaveText('—');
  await expect(current.getByRole('link',{name:'Detalji za Training Status'})).toBeVisible();
});


test('Sažetak lists only three eligible recent activities with stable links and the full archive',async({page})=>{
  await page.setViewportSize({width:390,height:900});
  await stubPortal(page);
  await page.addInitScript(()=>document.addEventListener('analytics:activity-select',e=>{
    sessionStorage.setItem('test-last-summary-activity',String((e as CustomEvent).detail.id));
  }));
  await page.goto('/#training-load');
  const recent=page.locator('#ps-summary .ps-latest');
  await expect(recent.locator('.ps-row')).toHaveCount(3);
  await expect(recent.locator('[data-ps-activity]')).toHaveCount(3);
  expect(await recent.locator('[data-ps-activity]').evaluateAll(nodes=>nodes.map(el=>(el as HTMLElement).dataset.psActivity))).toEqual(['1090','1091','1092']);
  await expect(recent).not.toContainText('Sauna');
  await expect(recent.getByRole('link',{name:'Sve aktivnosti'})).toHaveAttribute('href','#activity-details');
  const date=await page.locator('#date').inputValue();
  await recent.locator('[data-ps-activity="1092"]').click();
  await expect(page).toHaveURL(/#activity-details$/);
  await expect.poll(()=>page.evaluate(()=>sessionStorage.getItem('test-last-summary-activity'))).toBe('1092');
  await expect(page.locator('#date')).toHaveValue(date);
  await expect.poll(()=>page.locator('#ps-items [data-ps-activity]').count()).toBeGreaterThan(3);
});

test('Sažetak does not claim a next Runna event from a partial week or invent an activity identity',async({page})=>{
  await stubPortal(page);
  await page.route('**/api/analytics/overview-week?*',r=>{
    const start=new URL(r.request().url()).searchParams.get('start')!;
    const days=Array.from({length:7},(_,i)=>({date:shift(start,i),activities:[],
      planCoverage:i===4?'partial':'complete',
      plans:i===6?[{id:'p6',allDay:true,title:'Neprikazani kasniji termin',distanceKm:5,link:{state:'none'}}]:[]}));
    return r.fulfill({json:{ok:true,start,today:day,days,totals:{actualKm:6,plannedKm:16,remainingKm:10}}});
  });
  await page.route('**/api/analytics/training-log?*',r=>{
    const d=new URL(r.request().url()).searchParams.get('day')!;
    const fixture=archiveData(d);
    const entries=[{...fixture.activities[0],id:null,name:'Zapis bez poveznice'}, {...fixture.activities[1],date:shift(d,1),name:'Budući zapis'}];
    return r.fulfill({json:{...fixture,activities:entries}});
  });
  await page.goto('/#training-load');
  const plan=page.locator('#ps-summary .ps-schedule');
  await expect(plan.getByRole('link',{name:'Plan',exact:true})).toHaveAttribute('href','#performance-plan');
  await expect(plan.locator('[data-plan-key],dd')).toHaveCount(0);
  await expect(plan).toContainText('dio tjedna može biti nepotpun');
  const recent=page.locator('#ps-summary .ps-latest');
  await expect(recent.locator('.ps-row')).toHaveCount(1);
  await expect(recent).toContainText('Zapis bez poveznice');
  await expect(recent).not.toContainText('Budući zapis');
  await expect(recent.locator('[data-ps-activity]')).toHaveCount(0);
  await expect(recent.getByRole('link',{name:'Sve aktivnosti'})).toBeVisible();
});


for(const input of ['mouse','drag','keyboard'])test('same-day dashboard continuation keeps the daily CSV disclosure in reach · '+input,async({page})=>{
  await page.setViewportSize({width:1366,height:900});
  const {publish,finish,reads}=await stagedTrendUpdate(page,157);
  const errors:string[]=[];
  page.on('pageerror',err=>errors.push(err.message));
  await page.goto('/#training-trends');
  const panel=page.locator('#daily-training-data'), summary=panel.locator('summary').first();
  await expect(panel.getByText('Tablica mjerenja')).toHaveCount(1);
  await expect(page.locator('#performance-timeline')).toBeVisible();
  await page.evaluate(async()=>{await document.fonts.ready;await new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())))});
  const visibility=()=>summary.evaluate(el=>new Promise<{hit:boolean,ratio:number}>(resolve=>{
    const observer=new IntersectionObserver(([entry])=>{
      observer.disconnect();
      const b=entry.boundingClientRect;
      resolve({hit:el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2)),ratio:entry.intersectionRatio});
    });
    observer.observe(el);
  }));
  if(input!=='keyboard'){
    await page.mouse.move(750,390);
    await page.mouse.wheel(0,(await summary.boundingBox())!.y-380);
    await summary.hover();
  }else{
    for(let i=0;i<55&&!await summary.evaluate(el=>el===document.activeElement);i++)await page.keyboard.press('Tab');
    await expect(summary).toBeFocused();
  }
  await expect.poll(async()=>(await visibility()).hit).toBe(true);
  const initial=await visibility();
  expect(initial.ratio).toBeGreaterThan(0);
  const check=async()=>{
    const now=await visibility();
    expect(now.hit).toBe(true);
    expect(now.ratio).toBeGreaterThanOrEqual(initial.ratio);
  };
  const events:string[]=[];
  await page.exposeFunction('recordDisclosure',(type:string)=>events.push(type));
  await summary.evaluate(el=>{
    const report=(type:string)=>(window as any).recordDisclosure(type);
    el.addEventListener('pointerdown',e=>{if(e.isTrusted)report('down')});
    el.parentElement!.addEventListener('toggle',()=>report('toggle'));
  });
  const box=(await summary.boundingBox())!;
  if(input!=='keyboard'){
    await summary.hover();
    await page.mouse.down();
    await expect.poll(()=>events.slice()).toEqual(['down']);
  }
  try{
    publish();
    await expect.poll(reads).toBeGreaterThan(1);
    await expect(page.locator('#performance-timeline')).toBeHidden();
    await check();
    const response=page.waitForResponse(r=>r.url().includes('/api/analytics/training-log?')&&r.status()===200);
    finish();
    await (await response).finished();
    if(input!=='keyboard'){
      // Paint is intentionally held until release. Never wait for the chart to release the mouse.
      await page.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
      await expect(page.locator('#performance-timeline')).toBeHidden();
      await check();
      if(input==='drag')await page.mouse.move(box.x+box.width/2,box.y-24,{steps:5});
    }
  }finally{
    finish();
    if(input!=='keyboard')await page.mouse.up();
  }
  await expect(page.locator('#performance-timeline')).toBeVisible();
  await check();
  await expect(summary).toBeFocused();
  if(input==='drag'){
    await expect(panel).not.toHaveAttribute('open','');
    expect(events).toEqual(['down']);
  }
  if(input!=='mouse')await page.keyboard.press('Enter');
  await expect(panel).toHaveAttribute('open','');
  await expect.poll(()=>events.slice()).toEqual(input==='keyboard'?['toggle']:['down','toggle']);
  await expect(panel.getByText('Tablica mjerenja')).toBeVisible();
  await panel.getByRole('button',{name:'Dnevni load',exact:true}).click();
  await panel.getByText('Tablica mjerenja').click();
  await expect(panel.locator('.ps-measures tbody td').first()).toHaveText('157');
  await expect(page.locator('#date')).toHaveValue(day);
  expect(errors).toEqual([]);
});

async function stagedTrendUpdate(page:Page,updatedLoad?:number){
  await stubPortal(page);
  let publish!:()=>void, finish!:()=>void;
  const next=new Promise<void>(resolve=>{publish=resolve});
  const archive=new Promise<void>(resolve=>{finish=resolve});
  await page.route('**/api/dashboard?**',async r=>{
    const params=new URL(r.request().url()).searchParams;
    const follow=params.has('continuation');
    if(follow)await next;
    return r.fulfill({json:{...portalData(params.get('date')!),continuation:follow?null:'a'.repeat(32)}});
  });
  let reads=0;
  await page.route('**/api/analytics/training-log?*',async r=>{
    const data=archiveData(new URL(r.request().url()).searchParams.get('day')!);
    if(++reads>1){
      await archive;
      if(updatedLoad!==undefined)data.activities[0].trainingLoad=updatedLoad;
    }
    return r.fulfill({json:data});
  });
  return {publish,finish,reads:()=>reads};
}

for(const width of [1366,390])test('same-day continuation keeps the open table of daily measurements at '+width,async({page})=>{
  await page.setViewportSize({width,height:900});
  const {publish,finish,reads}=await stagedTrendUpdate(page,157);
  await page.goto('/#training-trends');
  const panel=page.locator('#daily-training-data'), table=panel.locator('.ps-measures');
  const first=table.locator('tbody td').first();
  const region=table.getByRole('region',{name:'Dnevne vrijednosti'});
  await expect(panel.getByText('Tablica mjerenja')).toHaveCount(1);
  if(width===390){
    // Exercise horizontal scrolling even when the sample rows would fit without it.
    await page.addStyleTag({content:'#daily-training-data .ps-measures > div{overflow-x:auto} #daily-training-data .ps-measures table{min-width:600px}'});
  }
  await panel.locator('summary').first().press('Enter');
  await panel.getByRole('button',{name:'Dnevni load',exact:true}).press('Enter');
  await panel.getByRole('button',{name:'7 dana',exact:true}).press('Enter');
  await table.locator('summary').press('Enter');
  await expect(first).toHaveText('100');
  await expect(first).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(region).toBeFocused();
  if(width===390){
    await region.evaluate(el=>{el.scrollLeft=80});
    await expect(region).toHaveJSProperty('scrollLeft',80);
    await expect(region).toBeFocused();
  }
  publish();
  try{
    await expect.poll(reads).toBeGreaterThan(1);
    await expect(first).toBeVisible();
  }finally{finish();}
  await expect(first).toHaveText('157');
  await expect(table.locator('tbody tr')).toHaveCount(7);
  await expect(table).toHaveAttribute('open','');
  await expect(first).toBeVisible();
  await expect(region).toBeFocused();
  if(width===390)await expect(region).toHaveJSProperty('scrollLeft',80);
});

for(const width of [390,1366])test('R62 pending first archive preserves pressed Daily data disclosure '+width,async({page},info)=>{
  await page.setViewportSize({width,height:900});await stubPortal(page);
  let asked=false, release!:()=>void; const gate=new Promise<void>(r=>release=r);
  await page.route('**/api/analytics/training-log?*',async r=>{
    asked=true;await gate;const d=new URL(r.request().url()).searchParams.get('day')||day;
    await r.fulfill({json:archiveData(d)}).catch(()=>{});
  });
  await page.addInitScript(()=>{(window as any).r62p=[];for(const k of ['pointerdown','pointerup','click','toggle'])document.addEventListener(k,(e:any)=>{
    if(e.type==='toggle'&&e.target.id!=='daily-training-data')return;
    (window as any).r62p.push([e.type,e.isTrusted,e.target.tagName,e.target.id,e.target.closest('summary')?.closest('details')?.id,document.querySelector('#daily-training-data')?.hasAttribute('open'),performance.now(),document.getElementById('daily-training-data')?.getBoundingClientRect().top]);
  },true)});
  try{
    await page.goto('/#training-trends'); const e=page.locator('#daily-training-data'),b=e.locator(':scope > summary');
    await expect.poll(()=>asked).toBe(true);
    await expect(page.locator('#training-trends .ps-verify')).toBeVisible();
    await expect(page.locator('#performance-timeline')).toBeHidden();
    await expect(e).toBeVisible();await expect(e).not.toHaveAttribute('open','');
    // Scroll as a reader, then press and release the same point across the first archive reply.
    await b.evaluate(n=>n.scrollIntoView({block:'center',behavior:'instant'}));
    const box=await b.boundingBox();expect(box).toBeTruthy(); const x=box!.x+box!.width/2,y=box!.y+box!.height/2;
    await page.mouse.move(x,y);await page.mouse.down();
    expect(await page.evaluate(()=>(window as any).r62p.some((a:any[])=>a[0]==='pointerdown'&&a[1]&&a[4]==='daily-training-data'))).toBe(true);
    const received=page.waitForResponse(r=>r.url().includes('/api/analytics/training-log?')&&r.status()===200);
    release();await (await received).finished();
    await page.evaluate(()=>new Promise<void>(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
    await page.mouse.up();
    await expect(page.locator('#training-trends .ps-verify')).toHaveCount(0);await expect(e.locator('.ps-measures')).toBeAttached();
    await expect(e).toHaveAttribute('open','',{timeout:2500});
    await expect(e.getByText('Tablica mjerenja',{exact:true})).toBeVisible();
    expect(await page.evaluate(()=>(window as any).r62p.some((a:any[])=>a[0]==='click'&&a[1]&&a[4]==='daily-training-data'))).toBe(true);
    await b.focus();await page.keyboard.press('Enter');await expect(e).not.toHaveAttribute('open','');
    await b.evaluate(n=>n.scrollIntoView({block:'center',behavior:'instant'}));const end=await b.boundingBox();
    await page.mouse.move(end!.x+end!.width/2,end!.y+end!.height/2);await page.mouse.down();await page.mouse.move(end!.x+end!.width/2,end!.y-24,{steps:5});await page.mouse.up();
    await expect(e).not.toHaveAttribute('open','');
  } finally {release();await info.attach('trusted-events',{body:JSON.stringify(await page.evaluate(()=>(window as any).r62p).catch(()=>null)),contentType:'application/json'})}
});

for(const width of [390,1366])for(const action of ['commit','drag','cancel'])test('R63 late archive failure honors stationary disclosure '+action+' '+width,async({page},info)=>{
 await page.setViewportSize({width,height:900});await stubPortal(page);
 let unlock!:()=>void, asked=false;const gated=new Promise<void>(r=>unlock=r);
 await page.route('**/api/analytics/training-log?*',async r=>{asked=true;await gated;await r.fulfill({status:503,json:{ok:false}}).catch(()=>{})});
 await page.addInitScript(()=>{(window as any).r63=[];for(const name of ['pointerdown','pointerup','pointercancel','click','toggle'])document.addEventListener(name,(e:any)=>{if(e.type==='toggle'&&e.target.id!=='daily-training-data')return;(window as any).r63.push([e.type,e.isTrusted,e.pointerId,e.clientX,e.clientY,e.target.closest('summary')?.closest('details')?.id,e.target.id,e.target.tagName,document.getElementById('daily-training-data')?.hasAttribute('open'),performance.now()])},true)});
 try{
 await page.goto('/#training-trends',{waitUntil:'domcontentloaded'});await expect.poll(()=>asked).toBe(true);
 const d=page.locator('#daily-training-data'),b=d.locator(':scope > summary');await expect(b).toBeVisible();await expect(d).not.toHaveAttribute('open','');
 await b.evaluate(n=>n.scrollIntoView({block:'center',behavior:'instant'}));const box=await b.boundingBox();expect(box).toBeTruthy();const x=box!.x+box!.width/2,y=box!.y+3;
 await page.mouse.move(x,y);await page.mouse.down();expect(await page.evaluate(()=>(window as any).r63.some((e:any[])=>e[0]==='pointerdown'&&e[1]&&e[5]==='daily-training-data'))).toBe(true);
 if(action==='drag')await page.mouse.move(x+18,y-30,{steps:2});
 if(action==='cancel')await page.evaluate(()=>{const id=(window as any).r63.find((e:any[])=>e[0]==='pointerdown')[2];document.querySelector('#daily-training-data > summary')?.dispatchEvent(new PointerEvent('pointercancel',{bubbles:true,pointerId:id,isPrimary:true}))});
 const req=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/analytics/training-log'&&r.status()===503);unlock();await(await req).finished();
 await expect(page.locator('#training-trends .ps-verify button')).toBeVisible({timeout:1500});
 await page.evaluate(()=>new Promise<void>(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
 const hit=await page.evaluate(([x,y])=>document.elementFromPoint(x,y)?.closest('summary')?.closest('details')?.id,[x,y]);
 await info.attach('actual-hit',{body:JSON.stringify({x,y,hit,box,after:await b.boundingBox()}),contentType:'application/json'});
 if(action==='commit')expect(hit).not.toBe('daily-training-data');
 await page.mouse.up();await page.evaluate(()=>new Promise<void>(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
 if(action==='commit'){
   await expect(d).toHaveAttribute('open','',{timeout:2500});
   await expect(page.locator('#training-trends .ps-verify button')).toBeVisible(); // Do not invent the missing measurements.
 }
 else{
   await expect(d).not.toHaveAttribute('open','',{timeout:1500});
   await b.focus();await page.keyboard.press('Space');await expect(d).toHaveAttribute('open','');
   await page.keyboard.press('Space');await expect(d).not.toHaveAttribute('open','');
 }
 }finally{unlock();await info.attach('trusted-events',{body:JSON.stringify(await page.evaluate(()=>(window as any).r63).catch(()=>null)),contentType:'application/json'})}
});

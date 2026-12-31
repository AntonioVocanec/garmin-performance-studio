import {test, expect, type Page} from '@playwright/test';
import {mockDashboardApi, dashboardPayload} from './fixtures';
import {runMetrics, runTab} from './run-navigation';

test.use({serviceWorkers:'block',reducedMotion:'reduce'});

async function open(page:Page,width:number,indoor:boolean,withTrace=false,watchOnly=false){
  const day='2026-10-31';
  await page.setViewportSize({width,height:905});
  await page.clock.setFixedTime(new Date(day+'T14:00:00Z'));
  await mockDashboardApi(page,{expandedOverview:true});
  const run={id:'108',name:'Trening',type:indoor?'treadmill_running':'running',indoor,isRun:true,
    day,date:day+'T09:00:00',meters:4000,distanceMeters:4000,durationSeconds:1200,paceSecondsPerKm:300,avgHeartRate:140};
  const dashboard=dashboardPayload(day);
  Object.assign(dashboard.normalized,{activity:run,activities:[run],activitiesOnDate:[run]});
  await page.route('**/api/dashboard?**',r=>r.fulfill({json:dashboard}));
  const missing={value:null,knownSum:null,total:0,covered:0,estimated:false};
  const food={date:'2026-10-30',complete:false,entryCount:0,targets:{},
    metrics:{carbs:{...missing,unit:'g',recorded:missing},kcal:{...missing,unit:'kcal',recorded:missing}}};
  const context={metrics:{},previousTraining:{date:food.date,load:null,activityCoverage:false,activityCount:0}};
  await page.route('**/api/analytics/training-nutrition?**',r=>r.fulfill({json:{
    ok:true,date:day,start:'2026-10-24',windowDays:7,food,context,
    workouts:[{run:{...run,date:day},groups:[],mixed:false,verdict:'unavailable'}],
    coverage:{completeDays:7,expectedDays:7,selectedDayComplete:true}
  }}));
  const trace=withTrace?Array.from({length:80},(_,i)=>[i*15,(i+1)*50,120+i%30,3.3,275,null,176]):[];
  const km=indoor||watchOnly?[]:[7.4,null,0,-6.5].map((head,i)=>({km:i+1,pace:300,power:295,pulse:140,coverage:1,head}));
  const laps=watchOnly?[304,302,298,296].map((durationSeconds,i)=>({durationSeconds,distanceMeters:1000,avgHeartRate:135+i*3})):[];
  const unalignedLaps=indoor?Array.from({length:12},(_,i)=>({distanceMeters:i%2===0?250:300,durationSeconds:100,
    avgHeartRate:i===2?null:130+i,power:i===0?0:255+i,elevationGain:null})):[];
  await page.route('**/api/analytics/run-catalog',r=>r.fulfill({json:{ok:true,
    items:[{...run,km:km.length,laps:unalignedLaps.length+laps.length,bins:trace.length,hill:0}]}}));
  await page.route('**/api/analytics/run-insights/108?**',r=>r.fulfill({json:{
    ok:true,profile:{max:195,rest:49,coefficients:'male',date:day,floors:[95,116,132,147,165]},
    review:{watchRpe:null,watchFeel:null,manualRpe:null,manualFeel:null},run:{
      ...run,s:{distanceMeters:4000,durationSeconds:1200,elapsedSeconds:1200,power:295,avgHeartRate:140,maxHeartRate:178},
      bins:trace,period:withTrace?15:null,hill:{},km,zones:watchOnly?[]:[0,120,600,300,120],zoneSource:withTrace?'fit':undefined,weather:{},
      path:[],gpsState:'no_gps',laps,unalignedLaps
    }
  }}));
  const calls:string[]=[];
  await page.route('**/api/activities/108/conditions**',r=>{
    const retry=r.request().url().includes('retry=true');
    calls.push(retry?'retry':'first');
    return r.fulfill({json:{ok:true,activityId:'108',reason:retry?null:'Nema podataka o ruti.',
      weather:{status:retry?'available':'unavailable',source:retry?'Open-Meteo':null,temp:null,wind:null},
      wind:{status:retry?'partial':'unavailable',coverage:retry ? .75 : 0,headMeters:1000,tailMeters:1000,crossMeters:1000},
      segments:retry?[{km:1,expected:1000,meters:1000,coverage:1,head:8.3,cross:2.6,pace:300,hr:140,ascent:0}]:[]
    }});
  });
  await page.goto('/#run-analysis');
  const panel=page.locator('#run-analysis-panel'),detail=panel.locator('.new-insights[data-activity="108"]');
  await expect(detail).toBeVisible();
  return {panel,detail,calls};
}

for(const width of [390,1366]){
  test('Prosjeci sata su stupci bez izmišljenih udjela zona prije FIT zapisa na '+width,async({page})=>{
    const {panel,detail}=await open(page,width,false,false,true);
    await expect(detail.locator('.lap-column').first()).toBeVisible();
    await runMetrics(panel,'puls');
    const pulse=detail.locator('#puls');
    await expect(pulse.getByRole('heading',{name:'Raspodjela zona pulsa'})).toBeVisible();
    await expect(pulse.getByRole('status')).toContainText('Z1–Z5');
    await expect(pulse.locator('.zone-row')).toHaveCount(0);
    await expect(pulse.locator('.lap-column')).toHaveCount(4);
    await expect(pulse.locator('line[stroke-width="2.5"]')).toHaveCount(0);
    await pulse.getByRole('slider').press('End');
    await expect(pulse).toContainText('144 bpm');
    expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
  });
  test('Neusklađena traka čuva dionice izvan vremenske osi i prikazuje zone pod pulsom na '+width,async({page})=>{
    const withTrace=width===1366;
    const {panel,detail,calls}=await open(page,width,true,withTrace);
    await runMetrics(panel,'puls');
    const pulse=detail.locator('#puls');
    await expect(pulse.getByRole('heading',{name:'Raspodjela zona pulsa'})).toBeVisible();
    await expect(pulse.locator('.zone-row')).toHaveCount(5);
    await expect(pulse.locator('.zone-row').nth(2)).toContainText('50,0 %');
    await expect(pulse.locator('.distribution')).toContainText(withTrace?'Izračun iz FIT pulsa · pragovi profila':'Garmin · cijelo trčanje');
    await expect(pulse.locator('.distribution')).toContainText('Izvan evidentiranih zona ostaje 1:00');
    await expect(pulse.locator('.distribution')).toContainText('(5,0 %)');
    await expect(pulse.getByRole('slider')).toHaveCount(withTrace?1:0);
    if(withTrace){
      await detail.getByRole('button',{name:'Prikaži sve grafove'}).click();
      await expect(pulse.locator('.distribution')).toHaveCount(1);
    }
    await runTab(panel,'Dionice');
    const chart=detail.getByRole('region',{name:'Graf po broju dionice'});
    await expect(chart).toBeVisible();
    await expect(chart.getByRole('listitem')).toHaveCount(12);
    await expect(chart.locator('strong')).toHaveText('6:40 /km');
    await chart.getByRole('button',{name:'Puls',exact:true}).click();
    await chart.locator('li button').first().press('End');
    await expect(chart.locator('strong')).toHaveText('141 bpm');
    await chart.locator('li button').nth(2).click();
    await expect(chart.locator('strong')).toHaveText('Nema mjerenja');
    await chart.getByRole('button',{name:'Snaga',exact:true}).click();
    await chart.locator('li button').nth(2).press('Home');
    await expect(chart.locator('strong')).toHaveText('0 W');
    await expect(detail.locator('.range-bar,#clear')).toHaveCount(0);
    await expect(detail.getByRole('button',{name:'Vjetar po kilometrima'})).toHaveCount(0);
    expect(await panel.evaluate(n=>n.scrollWidth-n.clientWidth)).toBeLessThan(2);
    expect(calls).toEqual([]);
  });
  test('Arhivirani čeoni vjetar i detaljni izvor s pokrivenošću na '+width,async({page})=>{
    const {panel,detail,calls}=await open(page,width,false);
    await runMetrics(panel,'uvjeti');
    const conditions=panel.getByRole('region',{name:'Vrijeme i vjetar na ruti'});
    const summary=conditions.locator('summary');
    await expect(summary).toContainText('Izvor procjene i pokrivenost rute');
    await expect(conditions.locator('details')).toHaveJSProperty('open',true);
    await summary.click();
    await expect(conditions.locator('details')).toHaveJSProperty('open',false);
    const card=detail.locator('#uvjeti');
    await expect(card).toContainText('Arhivirani čeoni vjetar');
    await card.getByRole('button',{name:'Vjetar po kilometrima'}).click();
    const archived=panel.getByRole('list',{name:'Arhivirani čeoni vjetar po kilometrima'});
    await expect(archived).toBeFocused();
    const items=archived.getByRole('listitem');
    await expect(items).toHaveCount(4);
    await expect(items.nth(0)).toContainText('U prsa 7,4 km/h');
    await expect(items.nth(1)).toContainText('Nema podatka');
    await expect(items.nth(2)).toContainText('0,0 km/h');
    await expect(items.nth(3)).toContainText('U leđa 6,5 km/h');
    await expect(conditions).toBeHidden();
    expect(await panel.evaluate(n=>n.scrollWidth-n.clientWidth)).toBeLessThan(2);
    await runMetrics(panel,'uvjeti');
    await expect(conditions.locator('details')).toHaveJSProperty('open',false);
    await summary.click();
    await panel.getByRole('button',{name:'Ponovno učitaj uvjete'}).click();
    await expect(summary).toContainText('75 %');
    await expect(conditions.locator('details')).toHaveJSProperty('open',true);
    await expect(card).not.toContainText('Arhivirani čeoni vjetar');
    await card.getByRole('button',{name:'Vjetar po kilometrima'}).click();
    await expect(archived).toHaveCount(0);
    await expect(panel.getByRole('list',{name:'Uvjeti po kilometrima'})).toContainText('Bočno 2,6 km/h');
    expect(calls).toEqual(['first','retry']);
  });
}

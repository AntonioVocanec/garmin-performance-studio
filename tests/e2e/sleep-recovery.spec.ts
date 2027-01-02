import {test, expect, type Page} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

test.use({serviceWorkers:'block',reducedMotion:'reduce'});
const date='2026-01-02';
function night(d=date,period=1) {
  const offset=(k:number)=>new Date(Date.parse(d)+86400000*k).toISOString().slice(0,10);
  const a=Date.parse(d+'T05:30Z')-8*3600000, end=a+8*3600000;
  let t=a;
  const levels=[[1,20],[0,55],[1,60],[2,25],[3,5],[1,20],[0,35],[1,60],[2,40],[3,10],[1,75],[2,35],[1,35],[3,5]].map(([j,n])=>[t,t+=n*60000,j]);
  const samples=Array.from({length:240},(_,k)=>[a+k*120000,Math.round(52+6*Math.sin(k/12)+4*Math.cos(k/8))]);
  return {ok:true,contract:'sleep-v1',date:d,period,summary:{totalSeconds:27600,score:86,sleepTargetMinutes:475,
    deepSeconds:5400,lightSeconds:16200,remSeconds:6000,awakeSeconds:1200,
    averageHeartRate:52,averageSpO2:97,averageRespiration:13,napSeconds:900,interval:{startAt:a,endAt:end}},
    details:{
      factors:{overall:'GOOD',totalDuration:'EXCELLENT',deepPercentage:'GOOD',lightPercentage:'GOOD',remPercentage:'FAIR',restlessness:'FAIR',stress:'EXCELLENT'},
      metrics:{lowestRespirationValue:8,restlessMomentsCount:24,avgSkinTempDeviationC:-0.2,hrvStatus:'BALANCED',
        bodyBatteryChange:56,lowestSpO2Value:94,breathingDisruptionSeverity:'NONE',restingHeartRate:48,avgSleepStress:14,avgOvernightHrv:75,
        sleepScoreFeedback:'POSITIVE_LONG_AND_RECOVERING'},
      timeline:{startAt:a,endAt:end,levels,heartRate:samples,respiration:[[a,13],[a+120000,12]],stress:[[a,24]],
        battery:[[a,20],[end,76]],oxygen:[[a,97]],hrv:[[a,72]],restless:[[a+180000,1]],breathing:[[a,end,0]]},
      need:{actual:475,date:d},nextNeed:{actual:455,baseline:470,date:offset(1),trainingFeedback:'NO_CHANGE',
        sleepHistoryAdjustment:'NO_CHANGE',hrvAdjustment:'NO_CHANGE',napAdjustment:'DECREASING'},
      alignment:{status:'BEHIND',optimalSleepWindowStartMins:-180,optimalSleepWindowEndMins:290,
        optimalSleepWindowMidpointMins:55,lastSleepMidpointMins:150},
      naps:[{startAt:end+6*3600000,seconds:900}]},
    history:Array.from({length:period},(_,k)=>({date:offset(k+1-period),totalSeconds:k===2?null:24500+k%8*800,score:78+k%12,sleepTargetMinutes:470-k%4*10})),
    fetchedAt:d+'T16:30:00Z',legacySeconds:null,note:'Lagani trening navečer.'};
}

async function setup(page:Page){
  await page.clock.setFixedTime(new Date(date+'T17:00:00Z'));
  await mockDashboardApi(page,{expandedOverview:true});
  const requests:string[]=[];
  const errors:string[]=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/api/analytics/sleep?**',async r=>{
    const params=new URL(r.request().url()).searchParams;
    expect(r.request().headers()['x-studio-tool-mode']).toBe('revision');
    const d=params.get('date')!;
    requests.push(d);
    const period=Number(params.get('period'));
    await r.fulfill({json:night(d,period)});
  });
  return {requests,errors};
}
const tool='[data-sleep]';
const openSleep=async(page:Page)=>{
  await page.goto('/#day-flow');
  const sleep=page.locator('#day-flow [data-action="sleep"]');
  await expect(sleep).toBeVisible();
  await sleep.press('Enter');
  await expect(page).toHaveURL(/#sleep-analysis$/);
  await expect(page.locator(tool)).toBeVisible();
};
const command=(page:Page,name:string)=>page.locator(tool).getByRole('button',{name,exact:true});

const selectNight=async(page:Page,value:string)=>{
  await page.locator('#date').evaluate((input:HTMLInputElement,v)=>{
    input.value=v;
    input.dispatchEvent(new Event('change',{bubbles:true}));
  },value);
  await expect(page.locator('#date')).toHaveValue(value);
};
const sleepDay=(page:Page)=>page.locator(tool+' .sleep-header time');

test('Tijek dana otvara odabranu noć, a Danas iz povijesti vraća jednu današnju noć',async({page},info)=>{
  const {requests,errors}=await setup(page);
  await page.setViewportSize({width:390,height:844});
  await page.goto('/#day-flow');
  await selectNight(page,'2026-01-01');
  await expect(page.locator('#dashboard-view-overview')).toHaveAttribute('data-rendered-date','2026-01-01');
  const link=page.locator('#day-flow [data-action="sleep"]');
  await expect(link).toBeVisible();
  await link.press('Enter');
  await expect(sleepDay(page)).toHaveAttribute('datetime','2026-01-01');
  await expect(page.locator(tool+' .night-grade')).toBeVisible();
  expect(requests).toEqual(['2026-01-01']);
  await command(page,'7 dana').click();
  await expect(page.locator(tool+' .history-bars svg rect')).toHaveCount(7);
  const today=command(page,'Danas');
  await expect(today).toBeVisible();
  await page.locator(tool+' .sleep-header').screenshot({path:info.outputPath('sleep-today.png')});
  await today.press('Enter');
  await expect(today).toHaveCount(0);
  await expect(command(page,'1 dan')).toHaveAttribute('aria-pressed','true');
  await expect(sleepDay(page)).toHaveAttribute('datetime',date);
  await expect(page.locator('#date')).toHaveValue(date);
  await expect(page.locator(tool+' .night-grade')).toBeVisible();
  expect(requests).toEqual(['2026-01-01','2026-01-01',date]);
  expect(errors).toEqual([]);
});

test('San pri povratku iz drugog alata prati danas, a u otvorenom prikazu čuva noć',async({page})=>{
  const {requests,errors}=await setup(page);
  await page.goto('/#sleep-analysis');
  await expect(page.locator(tool+' .night-grade')).toBeVisible();
  await selectNight(page,'2026-01-01');
  await expect(sleepDay(page)).toHaveAttribute('datetime','2026-01-01');
  await command(page,'Sleep Coach').click();
  await expect(page.locator(tool+' .recommendation')).toBeVisible();
  await page.evaluate(()=>window.dispatchEvent(new Event('analytics:dashboard')));
  await expect(page.locator('#date')).toHaveValue('2026-01-01');
  await page.locator('a[data-dashboard-view="performance"][href="#training-readiness"]').press('Enter');
  await expect(page).toHaveURL(/#training-readiness$/);
  await expect(page.locator('#date')).toHaveValue('2026-01-01');
  const start=requests.length;
  await page.locator('a[data-dashboard-view="performance"][href="#sleep-analysis"]').press('Enter');
  await expect(sleepDay(page)).toHaveAttribute('datetime',date);
  await expect(page.locator('#date')).toHaveValue(date);
  await expect(page.locator(tool+' .recommendation')).toBeVisible();
  expect(requests.slice(start)).toEqual([date]);
  expect(errors).toEqual([]);
});

test('San na povratku iz druge kartice računa današnji datum u Zagrebu',async({page})=>{
  const {errors}=await setup(page);
  await page.setViewportSize({width:390,height:844});
  await page.goto('/#sleep-analysis');
  await expect(page.locator(tool+' .night-grade')).toBeVisible();
  await selectNight(page,'2026-01-01');
  await expect(sleepDay(page)).toHaveAttribute('datetime','2026-01-01');
  await page.getByRole('tab',{name:'Pregled',exact:true}).click();
  await page.clock.setFixedTime(new Date('2026-01-02T23:10:00Z'));
  await page.getByRole('tab',{name:'Trening & Load'}).click();
  await expect(page).toHaveURL(/#sleep-analysis$/);
  await expect(sleepDay(page)).toHaveAttribute('datetime','2026-01-03');
  await expect(page.locator('#date')).toHaveValue('2026-01-03');
  expect(errors).toEqual([]);
});

test('Izbornik i povratak kroz povijest preglednika otvaraju današnju noć',async({page})=>{
  const {errors}=await setup(page);
  await page.goto('/#training-readiness');
  await selectNight(page,'2026-01-01');
  await expect(page.locator('#dashboard-view-performance')).toHaveAttribute('data-rendered-date','2026-01-01');
  await page.locator('#ps-rail a[data-ps-dest="sleep-analysis"]').click();
  await expect(page).toHaveURL(/#sleep-analysis$/);
  await expect(sleepDay(page)).toHaveAttribute('datetime',date);
  await selectNight(page,'2026-01-01');
  await expect(sleepDay(page)).toHaveAttribute('datetime','2026-01-01');
  await command(page,'7 dana').click();
  await expect(page.locator(tool+' .history-bars svg rect')).toHaveCount(7);
  await page.getByRole('tab',{name:'Pregled',exact:true}).click();
  await page.goBack();
  await expect(page).toHaveURL(/#sleep-analysis$/);
  await expect(sleepDay(page)).toHaveAttribute('datetime',date);
  await expect(command(page,'1 dan')).toHaveAttribute('aria-pressed','true');
  await expect(command(page,'Danas')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('recorded sleep opens the same night, stages, samples and coach',async({page})=>{
  const {requests,errors}=await setup(page);
  await openSleep(page);
  const panel=page.locator(tool);
  await expect(panel.locator('.night-grade')).toContainText('86');
  await expect(panel.locator('.hypnogram rect')).toHaveCount(14);
  await page.setViewportSize({width:390,height:844});
  const metrics=panel.locator('.night-readings');
  await expect.poll(()=>metrics.evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length)).toBe(2);
  await page.setViewportSize({width:1440,height:900});
  await expect.poll(()=>metrics.evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length)).toBe(4);
  await expect(page.locator('#date')).toHaveValue(date);
  await expect(panel).toContainText('7 h 40 min');
  await expect(panel).toContainText('Drijemanje');
  await expect(panel).toContainText('Lagani trening navečer.');
  await expect(panel.locator('textarea')).toHaveCount(0);
  await command(page,'Puls').click();
  await expect(panel.locator('.sensor path')).toHaveCount(1);
  const time=panel.getByRole('slider',{name:'Vrijeme na grafu sna'});
  await time.press('Home');
  await expect(time).toHaveAttribute('aria-valuetext',/22:30.*Lagani.*bpm/);
  await time.press('ArrowRight');
  await expect(time).toHaveAttribute('aria-valuetext',/Lagani/);
  await command(page,'Raspodjela').click();
  await expect(panel.locator('.wheel circle')).toHaveCount(4);
  await panel.getByRole('button',{name:/Duboki/}).press('Enter');
  await expect(panel.locator('.wheel')).toContainText('1 h 30 min');
  await command(page,'Sleep Coach').click();
  await expect(panel.locator('.recommendation')).toHaveText('7 h 35 min');
  await expect(panel).toContainText('15 min manje');
  await expect(panel).toContainText('21:00 – 04:50');
  await expect(panel).toContainText('22:30 – 06:30');
  await expect(panel).toContainText('Smanjuje potrebu');
  expect(requests).toEqual([date]);
  expect(errors).toEqual([]);
});

test('day, trend and coach navigation retain the selected dashboard date',async({page})=>{
  const {errors}=await setup(page);
  await page.goto('/#sleep-analysis');
  const panel=page.locator(tool);
  await expect(panel.locator('.night-grade')).toBeVisible();
  for(const [name,n] of [['7 dana',7],['4 tjedna',28],['1 godina',365]] as const){
    await command(page,name).click();
    await expect(panel.locator('.history-bars svg rect')).toHaveCount(n);
    await expect(page.locator('#date')).toHaveValue(date);
  }
  await command(page,'Ocjena').click();
  await expect(panel.locator('.history-heading')).toContainText('Ocjena sna');
  await command(page,'Sleep Coach').click();
  await expect(panel.locator('.history-heading')).toContainText('Potreba za snom');
  await panel.getByRole('slider',{name:'Noć u razdoblju'}).press('ArrowLeft');
  await command(page,'Otvori noć').click();
  await expect(page.locator('#date')).toHaveValue('2026-01-01');
  await expect(command(page,'1 dan')).toHaveAttribute('aria-pressed','true');
  await expect(panel.locator('.recommendation')).toBeVisible();
  expect(errors).toEqual([]);
});

test('no sleep never implies a zero, failed and late responses cannot leak the wrong night',async({page})=>{
  const {errors}=await setup(page);
  let mode='waiting';
  let release:()=>void;
  const slow=new Promise<void>(r=>release=r);
  await page.route('**/api/analytics/sleep?**',async r=>{
    const d=new URL(r.request().url()).searchParams.get('date')!;
    if(mode==='waiting'){await slow;return r.fulfill({json:night(d)})}
    if(mode==='error')return r.fulfill({status:503,json:{detail:'Nema podataka.'}});
    if(mode==='empty')return r.fulfill({json:{...night(d),summary:{},details:{},note:'',fetchedAt:null}});
    return r.fallback();
  });
  await page.goto('/#sleep-analysis');
  const panel=page.locator(tool);
  await expect(panel).toContainText('Učitavam noć');
  mode='error';
  await page.locator('#date').evaluate((el:HTMLInputElement)=>{el.value='2026-01-01';el.dispatchEvent(new Event('change',{bubbles:true}))});
  await expect(panel).toContainText('Pokušaj ponovno');
  release!();
  mode='empty';
  await command(page,'Pokušaj ponovno').click();
  await expect(panel).toContainText('Nema zapisa o noćnom snu');
  await expect(panel.locator('.night-grade')).toHaveCount(0);
  await expect(panel).not.toContainText('Lagani trening');
  await command(page,'Sleep Coach').press('Enter');
  await expect(panel).toContainText('još nema Garminove preporuke');
  expect(errors).toEqual([]);
});

const report={ok:true,date,model:'test-model',approval:'a'.repeat(64),
  content:JSON.stringify({summary:{score:86,totalSeconds:27600},timelineSeconds:{levels:[[0,1200,1]]},
    metrics:{avgOvernightHrv:75},coachForNextNight:{actual:455}})};
const answer={ok:true,date,model:report.model,saved:true,savedAt:'2026-01-02T08:13:00Z',changed:false,
  fields:['summary','metrics','timelineSeconds','coachForNextNight'],analysis:{overview:'Ocjena sna je 86.',phases:'Tijekom noći bilo je nekoliko kraćih buđenja.',
  nextStep:'Za iduću noć planiraj 7 h 35 min sna.',limits:'Faze su procjena sata.'}};

for(const width of [320,390,1366])test('AI izvještaj samo na zahtjev, uz potvrdu i lokalno spremanje · '+width,async({page},info)=>{
  const {errors}=await setup(page);
  await page.setViewportSize({width,height:900});
  const actions:string[]=[];
  let send!:()=>void;
  const hold=new Promise<void>(r=>send=r);
  await page.route('**/api/analytics/sleep/interpret',async r=>{
    const action=r.request().headers()['x-studio-sleep'];
    actions.push(action);
    expect(r.request().method()).toBe('POST');
    if(action==='preview'){
      expect(r.request().postDataJSON()).toEqual({day:date});
      return r.fulfill({json:report});
    }
    expect(r.request().postDataJSON()).toEqual({day:date,approval:report.approval});
    await hold;await r.fulfill({json:answer});
  });
  await openSleep(page);
  const panel=page.locator(tool),button=command(page,'AI tumačenje');
  await expect(button).toBeVisible();
  await command(page,'Sleep Coach').click();
  await command(page,'Ocjena sna').click();
  expect(actions).toEqual([]);
  await button.press('Enter');
  const section=panel.locator('#sleep-interpretation');
  await section.locator('summary').click();
  await expect(section.locator('textarea')).toHaveValue(report.content);
  await expect(section.locator('textarea')).not.toBeEditable();
  await section.locator('summary').click();
  await section.getByRole('button',{name:'Zatvori'}).click();
  await expect(button).toBeFocused();
  expect(actions).toEqual(['preview']);
  await button.click();
  const consent=section.getByRole('button',{name:/Pošalji OpenAI/});
  await expect(consent).toBeVisible();
  await section.screenshot({path:info.outputPath('sleep-review.png')});
  await consent.click();
  await expect(section.getByRole('status')).toContainText('obrađuje');
  await expect(consent).toHaveCount(0);
  send();
  await expect(section).toContainText(answer.analysis.nextStep);
  await expect(section).toContainText('Garmin Connect');
  await expect(section).toContainText('Spremljeno u OTKOR-u');
  await expect(panel.getByRole('button',{name:/AI tumačenje.*Spremljeno/})).toBeVisible();
  await section.screenshot({path:info.outputPath('sleep-answer.png')});
  expect(await section.evaluate(e=>e.scrollWidth-e.clientWidth)).toBeLessThanOrEqual(1);
  expect(await page.evaluate(text=>[localStorage,sessionStorage].some(s=>JSON.stringify(s).includes(text)),answer.analysis.overview)).toBe(false);
  await command(page,'Zatvori').click();
  await panel.getByRole('button',{name:/AI tumačenje.*Spremljeno/}).click();
  await expect(section).toContainText(answer.analysis.nextStep);
  await selectNight(page,'2026-01-01');
  await expect(section).toHaveCount(0);
  await expect(panel).not.toContainText(answer.analysis.nextStep);
  expect(actions).toEqual(['preview','preview','confirm']);
  expect(errors).toEqual([]);
});

test('AI prekid traži ponovni pregled bez automatskog slanja',async({page})=>{
  await setup(page);
  const actions:string[]=[];
  await page.route('**/api/analytics/sleep/interpret',r=>{
    const action=r.request().headers()['x-studio-sleep'];
    actions.push(action);
    if(action==='preview')return r.fulfill({json:report});
    return r.fulfill({status:409,json:{ok:false,error:'Podaci su se promijenili.'}});
  });
  await openSleep(page);
  await command(page,'AI tumačenje').click();
  const panel=page.locator('#sleep-interpretation');
  await panel.getByRole('button',{name:/Pošalji/}).click();
  await expect(panel).toContainText('Podaci su se promijenili.');
  await panel.getByRole('button',{name:'Ponovno pregledaj izvještaj'}).click();
  await expect(panel.getByRole('button',{name:/Pošalji/})).toBeVisible();
  expect(actions).toEqual(['preview','confirm','preview']);
});

for(const width of [320,390,1440])test('Spremljeno tumačenje pripada odabranoj noći i ostaje nakon neuspjeha '+width,async({page})=>{
  const {errors}=await setup(page);
  await page.setViewportSize({width,height:900});
  const actions:string[]=[];
  const old='2026-01-01';
  let changed=false;
  await page.route('**/api/analytics/sleep?**',r=>{
    const params=new URL(r.request().url()).searchParams;
    if(params.get('date')!==old||params.get('period')!=='1')return r.fallback();
    return r.fulfill({json:{...night(old),savedInterpretation:{...answer,date:old,changed}}});
  });
  await page.route('**/api/analytics/sleep/interpret',r=>{
    const action=r.request().headers()['x-studio-sleep'];
    actions.push(action);
    if(action==='preview')return r.fulfill({json:{...report,date:old}});
    return r.fulfill({status:502,json:{ok:false,error:'Neuspjela nova analiza.'}});
  });
  await page.goto('/#sleep-analysis');
  await expect(command(page,'AI tumačenje')).toBeVisible();
  await selectNight(page,old);
  const panel=page.locator('#sleep-interpretation');
  await page.getByRole('button',{name:/AI tumačenje.*Spremljeno/}).press('Enter');
  await expect(panel).toContainText(answer.analysis.overview);
  await expect(panel.locator('time')).toHaveAttribute('datetime',answer.savedAt);
  await expect(panel.locator('textarea')).toHaveCount(0);
  await command(page,'Danas').click();
  await expect(panel).toHaveCount(0);
  await expect(command(page,'AI tumačenje')).toBeVisible();
  await page.reload();
  await expect(command(page,'AI tumačenje')).toBeVisible();
  changed=true;
  await selectNight(page,old);
  await page.getByRole('button',{name:/AI tumačenje.*Starije/}).click();
  await expect(panel).toContainText('Podaci o snu naknadno su se promijenili');
  await expect(panel).toContainText(answer.analysis.overview);
  expect(actions).toEqual([]);
  await command(page,'Pripremi novo tumačenje').click();
  await expect(panel).toContainText('zamijenit će spremljeno');
  expect(actions).toEqual(['preview']);
  await panel.getByRole('button',{name:/Pošalji OpenAI/}).click();
  await expect(panel).toContainText('Neuspjela nova analiza.');
  await command(page,'Prikaži spremljeno tumačenje').click();
  await expect(panel).toContainText(answer.analysis.overview);
  expect(actions).toEqual(['preview','confirm']);
  expect(await page.locator(tool).evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
  expect(errors).toEqual([]);
});

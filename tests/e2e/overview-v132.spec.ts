import {test,expect,type Page} from '@playwright/test';
import {mockDashboardApi,dashboardPayload} from './fixtures';
import {shift} from '../../frontend/src/lib/analyticsApi';
import {situation,windows} from '../../frontend/src/overview/day13';
import type {Snapshot} from '../../frontend/src/overview/day';
import type {PlanChoice} from '../../frontend/src/overview/trainingV1';
import type {OverviewTraining} from '../../frontend/src/lib/overviewTraining';

const day='2026-12-13';
test.use({serviceWorkers:'block',reducedMotion:'reduce',timezoneId:'Europe/Zagreb'});
async function prepare(page:Page){
  const config={profile:'a'.repeat(64),ml:510,revision:'r1',pending:0,repairs:0};
  await page.clock.setFixedTime(new Date(day+'T14:00:00+01:00'));
  await mockDashboardApi(page);
  await page.route('**/api/dashboard?**',r=>{
    const date=new URL(r.request().url()).searchParams.get('date')!;
    const p=dashboardPayload(date);
    Object.assign(p.normalized,{overviewScope:config.profile,overviewSweat:{date,ml:config.ml,covered:1,
      entries:[{id:'12',name:'Trening',ml:config.ml,sauna:false,time:'08:15'}]}});
    return r.fulfill({json:p});
  });
  await page.route('**/api/analytics/overview-archive',r=>{
    if(r.request().method()==='POST'){config.repairs++;config.pending=0}
    return r.fulfill({json:{ok:true,pending:config.pending,days:90-config.pending,state:config.pending?'ready':'complete',
      start:shift(day,-90),end:shift(day,-1),empty:{hrv:3}}});
  });
  await page.route('**/api/analytics/overview-week?**',r=>{
    const start=new URL(r.request().url()).searchParams.get('start')!;
    const p={id:'p',revision:config.revision,date:day,title:'Lagano trčanje',description:'7 km',distanceKm:7,
      start:null,changed:true,link:{state:'none',version:1,activityId:null,candidates:[]}};
    const days=Array.from({length:7},(_,i)=>({date:shift(start,i),plans:shift(start,i)===day?[p]:[],
      activities:[],activityCoverage:'complete',planCoverage:'complete'}));
    return r.fulfill({json:{ok:true,today:day,start,end:days[6].date,days,totals:{plannedKm:7,actualKm:0,completed:0,planned:1,remainingKm:7,seconds:0,partial:false}}});
  });
  return config;
}
test('V1.3.2 · wake, unknown time, sauna, countdown and second session',()=>{
  const s={today:day,payload:{date:day,normalized:{}}} as Snapshot;
  const t={activities:[{time:'08:00',seconds:1200,isSauna:true}],available:true} as OverviewTraining;
  const next=[{time:'11:00'}] as PlanChoice[];
  expect(situation(s,t,[{time:''}] as PlanChoice[],'09:00',true).key).toBe('rest');
  expect(situation(s,t,next,'09:45',false).key).toBe('before');
  expect(situation(s,t,next,'09:45',false,{...windows,before:60}).key).toBe('day');
  t.activities[0].isSauna=false;
  expect(situation(s,t,next,'09:00',false).key).toBe('between');
  expect(situation(s,t,[],'10:20',false).key).toBe('after');
  expect(situation(s,t,[],'10:21',false).key).toBe('day');
});

test('V1.3.2 · restore encrypted draft, isolate profile, rotate and remove',async({page})=>{
  const config=await prepare(page);
  await page.setViewportSize({width:390,height:844});await page.goto('/');
  const note=page.locator('#v1-note');
  await page.locator('#v1-write').click();
  await note.fill('Privatna skica #132');
  await page.locator('.device-sketch summary').click();
  await page.getByText('Sačuvaj skicu na uređaju',{exact:true}).click();
  await expect(page.locator('#v1-entry')).toContainText('Šifrirana skica');
  expect(await page.evaluate(()=>JSON.stringify(localStorage))).not.toContain('Privatna skica');
  await page.reload();await page.locator('#v1-write').click();
  await expect(note).toHaveValue('Privatna skica #132');
  await page.setViewportSize({width:844,height:390});
  await expect(note).toHaveValue('Privatna skica #132');
  config.profile='b'.repeat(64);
  await page.reload();await page.locator('#v1-write').click();
  await expect(note).not.toHaveValue('Privatna skica #132');
  await page.keyboard.press('Escape');
  await page.locator('#v13-about').click();
  await page.getByText('Obriši lokalne skice i usporedbe',{exact:true}).click();
  await page.getByText('Potvrdi brisanje lokalnih podataka',{exact:true}).click();
  await expect(page.locator('.about')).toContainText('uklonjene');
  config.profile='a'.repeat(64);
  await page.reload();await page.locator('#v1-write').click();
  await expect(note).not.toHaveValue('Privatna skica #132');
});

test('V1.3.2 · a lost response does not trigger a second journal write',async({page})=>{
  await prepare(page);
  let writes=0,entry:unknown=null;
  await page.route('**/api/journal**',r=>{
    if(r.request().method()==='POST'){
      writes++;entry={...r.request().postDataJSON(),updatedAt:day+'T11:00:00Z'};
      return r.abort('failed');
    }
    return r.fulfill({json:{ok:true,date:day,entry,history:[],events:[],eventHistory:[]}});
  });
  await page.goto('/');await page.locator('#v1-write').click();
  await page.locator('#v1-note').fill('Spremi jednom');
  await page.locator('#v1-save-entry').click();
  await expect(page.locator('#v1-entry [role=alert]')).toBeVisible();
  await page.locator('#v1-save-entry').click();
  await expect(page.locator('#v1-entry')).toBeHidden();
  expect(writes).toBe(1);
});

test('V1.3.2 · mark a plan revision, preserve the snapshot and show a correction',async({page})=>{
  const config=await prepare(page);await page.goto('/');
  const about=page.locator('.about');
  await page.locator('#v13-about').click();
  await expect(about).toContainText('Runna · promjena plana');
  await about.getByText('Označi pregledano',{exact:true}).click();
  await expect(about).toContainText('Promjene su označene');
  config.ml=711;
  await page.reload();await page.locator('#v13-about').click();
  await expect(about).toContainText('Ispravak · Trening · 711 ml');
  await expect(about).not.toContainText('Runna · promjena plana');
  config.revision='r2';await page.reload();await page.locator('#v13-about').click();
  await expect(about).toContainText('Runna · promjena plana');
});

test('V1.3.2 · retry draft after transient storage failure',async({page})=>{
  await prepare(page);
  await page.addInitScript(()=>{
    const open=IDBFactory.prototype.open;
    let blocked=!sessionStorage.getItem('test-storage-ready');
    IDBFactory.prototype.open=function(name,version){
      if(name==='gps-overview-132' && blocked)throw Error('offline');
      return open.call(this,name,version);
    };
    window.addEventListener('storage-ready',()=>blocked=false);
  });
  await page.goto('/');await page.locator('#v1-write').click();
  const note=page.locator('#v1-note');
  await note.fill('Test ponovnog spremanja');
  await page.locator('.device-sketch summary').click();
  const save=page.getByText('Sačuvaj skicu na uređaju',{exact:true});
  await save.click();
  await expect(page.locator('#v1-entry')).toContainText('samo u ovoj sesiji');
  await page.evaluate(()=>{
    sessionStorage.setItem('test-storage-ready','1');
    window.dispatchEvent(new Event('storage-ready'));
  });
  await save.click();
  await expect(page.locator('#v1-entry')).toContainText('Šifrirana skica');
  await page.reload();await page.locator('#v1-write').click();
  await expect(note).toHaveValue('Test ponovnog spremanja');
});

test('V1.3.2 · offline draft survives resume while open and expires on its original date',async({page})=>{
  await prepare(page);
  let broken=false,writes=0;
  const later=shift(day,8);
  await page.route('**/api/journal**',r=>{
    if(r.request().method()==='POST')writes++;
    if(broken)return r.abort();
    const date=new URL(r.request().url()).searchParams.get('date')!;
    const entry=date===day?{mood:1,fatigue:0,notes:'Spremljeno',updatedAt:day+'T09:00:00Z'}:null;
    return r.fulfill({json:{ok:true,date,entry,history:[],events:[],eventHistory:[]}});
  });
  await page.goto('/');await page.locator('#v1-write').click();
  const note=page.locator('#v1-note');
  await note.fill('Lokalna bilješka');
  await page.locator('.device-sketch summary').click();
  await page.getByText('Sačuvaj skicu na uređaju',{exact:true}).click();
  await expect(page.locator('#v1-entry')).toContainText('Šifrirana skica');
  await page.keyboard.press('Escape');
  broken=true;
  await page.locator('#v1-write').click();
  await expect(note).toHaveValue('Lokalna bilješka');
  await expect(page.locator('#v1-entry')).toContainText('lokalna skica');
  // A resumed editor stays on its original day until the native close event.
  broken=false;
  const date=page.locator('#date');
  await page.clock.setFixedTime(new Date(later+'T14:00:00+01:00'));
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await expect(date).toHaveValue(day);
  await expect(note).toHaveValue('Lokalna bilješka');
  await page.keyboard.press('Escape');
  await expect(date).toHaveValue(later);
  await page.locator('#v1-write').click();
  await expect(note).toHaveValue('');
  await page.keyboard.press('Escape');
  // Check expiry on the original date, not just absence on another day.
  await date.fill(day);
  await date.blur();
  await page.locator('#v1-write').click();
  await expect(note).toHaveValue('Spremljeno');
  expect(writes).toBe(0);
});

test('V1.3.2 · rapid reopen ignores the previous dialog close while reading',async({page})=>{
  await prepare(page);
  let release!:()=>void;
  const pending=new Promise<void>(resolve=>{release=resolve});
  let waiting=false;
  await page.route('**/api/journal**',async r=>{
    const notes=waiting?'Novi odgovor':'Prvi odgovor';
    if(waiting)await pending;
    await r.fulfill({json:{ok:true,date:day,entry:{mood:1,fatigue:0,notes,updatedAt:day+'T09:00:00Z'},history:[],events:[],eventHistory:[]}});
  });
  await page.goto('/');
  await page.locator('#v1-write').click();
  const note=page.locator('#v1-note');
  await expect(note).toHaveValue('Prvi odgovor');
  waiting=true;
  await page.evaluate(()=>new Promise<void>(resolve=>{
    const dialog=document.querySelector<HTMLDialogElement>('#v1-entry')!;
    dialog.addEventListener('close',()=>resolve(),{once:true});
    dialog.close();
    document.querySelector<HTMLButtonElement>('#v1-write')!.click();
  }));
  release();
  await expect(note).toHaveValue('Novi odgovor');
});

test('V1.3.2 · concurrent edits from independent browser profiles use real journal versions',async({browser,baseURL},info)=>{
  test.skip(!info.project.outputDir.includes('overview-qa')||!baseURL?.startsWith('http://127.0.0.1:'),'Needs a disposable local archive');
  const contexts=await Promise.all([0,1].map(()=>browser.newContext({baseURL,serviceWorkers:'block'})));
  try{
    const pages=await Promise.all(contexts.map(async context=>{
      const p=await context.newPage();await prepare(p);
      await p.route('**/api/journal**',r=>r.continue());
      await p.goto('/');await p.locator('#v1-write').click();
      await expect(p.locator('#v1-note')).toBeVisible();
      return p;
    }));
    const [a,b]=pages;
    await a.locator('#v1-note').fill('Prvi preglednik');
    await b.locator('#v1-note').fill('Drugi preglednik');
    await a.locator('#v1-save-entry').click();
    await expect(a.locator('#v1-entry')).toBeHidden();
    await b.locator('#v1-save-entry').click();
    await expect(b.locator('#v1-entry')).toContainText('Prvi preglednik');
    await expect(b.locator('#v1-note')).toHaveValue('Drugi preglednik');
    await expect(b.locator('#v1-save-entry')).toBeDisabled();
    await b.getByText('Zadrži moje za provjeru').click();
    await b.locator('#v1-save-entry').click();
    await expect(b.locator('#v1-entry')).toBeHidden();
    expect((await (await a.request.get('/api/journal?date='+day)).json()).entry.notes).toBe('Drugi preglednik');
  }finally{await Promise.all(contexts.map(c=>c.close()))}
});

test('V1.3.2 · check completed days, repair once, remember timing',async({page})=>{
  const config=await prepare(page);config.pending=1;
  await page.goto('/');await page.locator('#v13-about').click();
  await expect(page.locator('[data-archive-status]')).toContainText('90/90 dana');
  expect(config.repairs).toBe(1);
  await page.keyboard.press('Escape');await page.locator('#v1-prefs').click();
  await page.locator('[data-settings=view]').click();
  await page.locator('[data-timing=before]').selectOption({label:'30 min'});
  await page.locator('#prefs-save').click();
  await page.reload();await page.locator('#v1-prefs').click();
  await page.locator('[data-settings=view]').click();
  await expect(page.locator('[data-timing=before] option:checked')).toHaveText('30 min');
  await page.keyboard.press('Escape');await page.locator('#v13-about').click();
  await expect(page.locator('[data-archive-status]')).toContainText('90/90 dana');
  expect(config.repairs).toBe(1);
});

test('delayed coverage cannot move a pressed local deletion confirmation',async({page})=>{
  const config=await prepare(page);
  let release!:()=>void;
  const gate=new Promise<void>(r=>release=r);
  await page.route('**/api/analytics/overview-archive',async route=>{
    await gate;
    await route.fallback();
  });
  await page.setViewportSize({width:844,height:390});
  await page.goto('/');
  await page.locator('#v13-about').click();
  await page.getByText('Obriši lokalne skice i usporedbe',{exact:true}).click();
  const confirm=page.getByText('Potvrdi brisanje lokalnih podataka',{exact:true});
  await confirm.scrollIntoViewIfNeeded();
  await expect(page.locator('.about')).toContainText('Čekam provjeru arhive');
  const box=(await confirm.boundingBox())!;
  const point={x:box.x+box.width/2,y:box.y+box.height/2};
  const hit=()=>confirm.evaluate((el,p)=>el.contains(document.elementFromPoint(p.x,p.y)),point);
  expect(await hit()).toBe(true);
  await page.mouse.move(point.x,point.y);
  await page.mouse.down();
  release();
  await expect(page.locator('.about')).toContainText('Svi izvori provjereni');
  const stillOverButton=await hit();
  await page.mouse.up();
  expect(stillOverButton).toBe(true);
  await expect(page.locator('.about')).toContainText('uklonjene');
  expect(config.repairs).toBe(0);
});

test('a late local comparison save cannot replace deletion feedback',async({page})=>{
  await prepare(page);
  await page.addInitScript(()=>{
    const put=IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put=function(value,key){
      const req=put.call(this,value,key);
      const tx=this.transaction;
      if(String(key).includes('/seen/')&&tx.oncomplete&&!(window as any).finishSeen){
        const done=tx.oncomplete;
        tx.oncomplete=e=>{(window as any).finishSeen=()=>done.call(tx,e)};
      }
      return req;
    };
  });
  await page.goto('/');
  await page.locator('#v13-about').click();
  await page.waitForFunction(()=>!!(window as any).finishSeen);
  await page.getByText('Obriši lokalne skice i usporedbe',{exact:true}).click();
  await page.getByText('Potvrdi brisanje lokalnih podataka',{exact:true}).press('Enter');
  const box=page.locator('.about');
  await expect(box).toContainText('uklonjene');
  await page.evaluate(()=>(window as any).finishSeen());
  await expect(box.getByRole('button',{name:'Označi pregledano'})).toBeEnabled();
  await expect(box).toContainText('uklonjene',{timeout:1500});
});

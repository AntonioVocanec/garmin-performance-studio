import {test,expect,type Page} from '@playwright/test';
import {mockDashboardApi} from './fixtures';
const monitor='/api/analytics/activity-sync/status',control='/api/analytics/activity-sync';
const alertName='Provjeri Garmin prijavu u postavkama sinkronizacije aktivnosti';
const states=(session:string,extra:Record<string,unknown>={})=>({enabled:true,running:false,wait:22,reason:null,restartPending:false,
  session:{state:session,checkedAt:session==='unknown'?null:1700000000},...extra});
async function fixture(page:Page,initial='denied'){
  await mockDashboardApi(page,{expandedOverview:true});
  let value=states(initial),statusCode=200,postError=false;const writes:any[]=[];let paused:Promise<void>|undefined;
  await page.route('**'+monitor,r=>r.fulfill({status:statusCode,json:statusCode===200?{ok:true,activitySync:value}:{detail:'SENSITIVE_MARKER'}}));
  await page.route('**'+control,async r=>{
    writes.push({method:r.request().method(),body:r.request().postDataJSON()});
    const wait=paused;if(wait)await wait; if(postError)return r.abort('failed');
    return r.fulfill({json:{ok:true,activitySync:{...value,restartPending:true}}});
  });
  return {writes,set:(s:string,extra:Record<string,unknown>={})=>{value=states(s,extra)},error:(code:number)=>{statusCode=code},
    rejectPost:(v:boolean)=>{postError=v},hold:(v?:Promise<void>)=>{paused=v}};
}
const button=(page:Page)=>page.getByRole('button',{name:alertName,exact:true});
for(const width of [320,390,1366])for(const [view,hash] of [['overview','view-overview'],['performance','vo2-max'],['nutrition','nutrition-diary'],['lab','blood-labs']]){
  test('actionable Garmin notice opens exact settings from '+view+' at '+width,async({page},info)=>{
    await page.setViewportSize({width,height:844});const f=await fixture(page);await page.goto('/#'+hash);
    await expect(page.locator('main.shell')).toHaveAttribute('data-active-view',view);
    const notice=button(page);
    await expect(notice).toBeVisible();
    await page.locator('#app-content').evaluate(el=>el.scrollTop=el.scrollHeight);
    await expect(notice).toBeInViewport();
    await notice.focus();await expect(notice).toBeFocused();await page.keyboard.press('Enter');
    const dlg=page.locator('dialog[open]');
    await expect(dlg).toBeVisible();
    await expect(dlg.getByRole('heading',{name:'Sinkronizacija detalja aktivnosti'})).toBeVisible();
    await expect(dlg.getByText('Prijava na Garmin nije uspjela.',{exact:false})).toBeVisible();
    await expect(dlg.getByText('Dopuna čeka pristup Garminu.')).toBeVisible();
    const box=await dlg.boundingBox();expect(box!.width).toBeLessThanOrEqual(width);
    const scroll=await dlg.evaluate(el=>({client:el.clientWidth,scroll:el.scrollWidth}));expect(scroll.scroll).toBeLessThanOrEqual(scroll.client);
    if(view==='overview'&&info.project.name==='chromium')await dlg.screenshot({path:info.outputPath('sync-denied-'+width+'.png')});
    expect(f.writes).toEqual([]); await page.keyboard.press('Escape');await expect(dlg).not.toBeVisible();await expect(view==='overview'?page.locator('#v1-prefs'):notice).toBeFocused();await expect(page.locator('main.shell')).toHaveAttribute('data-active-view',view);
  });
}
test('notifies only on confirmed intervention; restart cannot clear warning nor double-submit',async({page},info)=>{
  const f=await fixture(page,'unknown');await page.goto('/');
  const dlg=page.locator('#v1-preferences'),notice=button(page);
  await page.locator('#v1-prefs').click();await dlg.locator('[data-settings=garmin]').click();
  await expect(dlg.getByText('Prijava još nije provjerena.')).toBeVisible();
  const refresh=async(s:string,extra:Record<string,unknown>={})=>{f.set(s,extra);const res=page.waitForResponse(r=>new URL(r.url()).pathname===monitor);await dlg.getByRole('button',{name:'Provjeri stanje'}).click();await res};
  for(const s of ['renewing','limited','unavailable','verified']){
    await refresh(s,s==='limited'?{reason:'limited'}:{});await expect(notice).toHaveCount(0);
  }
  await refresh('due');await expect(notice).toHaveCount(1);await expect(dlg.getByText('Prijavu za Studio treba obnoviti.',{exact:false})).toBeVisible();
  await refresh('wrong_profile');await expect(dlg.getByText('Garmin račun ne odgovara ovoj arhivi.',{exact:false})).toBeVisible();
  await refresh('verified',{session:{state:'verified',checkedAt:1699999900}});await expect(notice).toHaveCount(1);
  await expect(dlg.getByText('Garmin račun ne odgovara ovoj arhivi.',{exact:false})).toBeVisible();
  await refresh('sign_in_required');
  await expect(dlg.getByText('Garmin traži novu prijavu.',{exact:false})).toBeVisible();
  await expect(notice).toHaveCount(1);const retry=dlg.getByRole('button',{name:'Pokušaj ponovno'});
  let release:()=>void=()=>{};f.hold(new Promise<void>(r=>release=r));
  await retry.evaluate((e:HTMLButtonElement)=>{e.click();e.click()});await expect.poll(()=>f.writes.length).toBe(1);
  release();await expect(dlg.getByText('Ponovno pokretanje sinkronizacije čeka siguran trenutak.')).toBeVisible();
  await expect(retry).toBeDisabled();await expect(notice).toHaveCount(1);
  expect(f.writes).toEqual([{method:'POST',body:{action:'restart'}}]);
  f.error(503);await dlg.getByRole('button',{name:'Provjeri stanje'}).click();await expect(dlg.getByText('Stanje sinkronizacije trenutačno nije dostupno.')).toBeVisible();
  await expect(dlg).not.toContainText('SENSITIVE_MARKER');await expect(notice).toHaveCount(1);
  f.error(200);await refresh('unknown');await expect(notice).toHaveCount(1);
  await refresh('renewed');await expect(notice).toHaveCount(0);
  await expect(dlg.getByText('Prijava je uspješno obnovljena.',{exact:false})).toBeVisible();
  if(info.project.name==='chromium')await dlg.screenshot({path:info.outputPath('sync-renewed.png')});
});

test('lost restart response is not retried until user checks; stopped worker is separate from known login',async({page})=>{
  const f=await fixture(page,'verified');await page.goto('/');await page.locator('#v1-prefs').click();
  const dlg=page.locator('#v1-preferences');await dlg.locator('[data-settings=garmin]').click();
  const read=dlg.getByRole('button',{name:'Provjeri stanje'}),retry=dlg.getByRole('button',{name:'Ponovno pokreni sinkronizaciju'});
  await expect(dlg.getByText('Prijava je potvrđena pri zadnjoj provjeri.',{exact:false})).toBeVisible();
  f.set('verified',{workerState:'stopped'});await read.click();
  const worker=page.getByRole('button',{name:'Otvori postavke zaustavljene sinkronizacije aktivnosti',includeHidden:true});
  await expect(dlg.getByText('Sinkronizacija je stala.',{exact:true})).toBeVisible();await expect(worker).toHaveCount(1);
  f.rejectPost(true);await retry.click();await expect(dlg.getByText('Nije potvrđeno je li zahtjev zaprimljen.',{exact:false})).toBeVisible();
  await expect(retry).toBeDisabled();expect(f.writes).toHaveLength(1);
  f.error(503);await read.click();await expect(dlg.getByText('Stanje sinkronizacije trenutačno nije dostupno.')).toBeVisible();
  await expect(worker).toHaveCount(1);expect(f.writes).toHaveLength(1);
  f.error(200);f.set('verified',{workerState:'recovered'});await read.click();await expect(worker).toHaveCount(0);
  await expect(dlg.getByText('Sinkronizacija ponovno radi.')).toBeVisible();await expect(retry).toBeEnabled();expect(f.writes).toHaveLength(1);
});

for(const width of [320,390])test('opening sync settings preserves the unsaved recipe in its original history entry at '+width,async({page})=>{
  await page.setViewportSize({width,height:844});
  const f=await fixture(page);const writes:string[]=[];
  page.on('request',r=>{if(r.method()!=='GET'&&new URL(r.url()).pathname.includes('/api/nutrition'))writes.push(r.method());});
  await page.goto('/#nutrition-recipes');await page.getByText('Novi recept',{exact:true}).click();
  const title=page.getByLabel('Naziv',{exact:true});await title.fill('Nespremljeni pokusni recept');
  const original=page.url();const dashboards:string[]=[];page.on('request',r=>{if(new URL(r.url()).pathname==='/api/dashboard')dashboards.push(r.url())});await button(page).click();const dlg=page.locator('dialog[open]');
  await expect(dlg.getByRole('heading',{name:'Sinkronizacija detalja aktivnosti'})).toBeVisible();
  await page.keyboard.press('Escape');await expect(button(page)).toBeFocused();expect(page.url()).toBe(original);expect(dashboards).toEqual([]);
  await expect(title).toHaveValue('Nespremljeni pokusni recept');expect(f.writes).toEqual([]);expect(writes).toEqual([]);
});

test('wall clock correction cannot turn a new current rejection into an old successful sign-in',async({page})=>{
  const f=await fixture(page,'verified');await page.goto('/');await page.locator('#v1-prefs').click();
  const dlg=page.locator('#v1-preferences');await dlg.locator('[data-settings=garmin]').click();
  await expect(dlg.getByText('Prijava je potvrđena pri zadnjoj provjeri.',{exact:false})).toBeVisible();
  f.set('denied',{session:{state:'denied',checkedAt:1699999880}});
  await dlg.getByRole('button',{name:'Provjeri stanje'}).click();await expect(dlg.getByText('Prijava na Garmin nije uspjela.',{exact:false})).toBeVisible();
  await expect(dlg).not.toContainText('Prijava je potvrđena pri zadnjoj provjeri.');await expect(button(page)).toHaveCount(1);expect(f.writes).toEqual([]);
});
for(const lost of [false,true])test('manual check is fresh after a '+(lost?'lost':'confirmed')+' restart receipt and an overlapping passive read',async({page})=>{
  const f=await fixture(page,'denied');await page.clock.install({time:new Date('2026-03-10T12:00:02Z')});await page.goto('/');await button(page).click();
  const dlg=page.locator('#v1-preferences'),retry=dlg.getByRole('button',{name:'Pokušaj ponovno'});await expect(retry).toBeEnabled();
  await page.clock.fastForward(16000);let unblockPost=()=>{},unblockRead=()=>{};f.hold(new Promise<void>(r=>unblockPost=r));f.rejectPost(lost);
  let count=0;let received=()=>{};const during=new Promise<void>(r=>received=r),gate=new Promise<void>(r=>unblockRead=r);
  await page.route('**'+monitor,async route=>{
    const i=++count;if(i===1){received();await gate;}
    await route.fulfill({json:{ok:true,activitySync:states(i===1?'denied':'verified')}}).catch(()=>{});
  });
  try{
    const written=page.waitForRequest(r=>new URL(r.url()).pathname===control);await retry.click();await written;
    await page.evaluate(()=>window.dispatchEvent(new Event('dashboard:clock-minute')));await during;
    unblockPost();await expect(dlg.getByText(lost?/Nije potvrđeno je li zahtjev zaprimljen/:/Zahtjev za ponovno pokretanje sinkronizacije je zaprimljen/)).toBeVisible();
    const read=dlg.getByRole('button',{name:'Provjeri stanje'});await read.click();await expect.poll(()=>count).toBe(2);
    await expect(dlg.getByText('Prijava je potvrđena pri zadnjoj provjeri.',{exact:false})).toBeVisible();
    const old=page.waitForResponse(r=>new URL(r.url()).pathname===monitor);unblockRead();await old;
    await expect(button(page)).toHaveCount(0);expect(f.writes).toHaveLength(1);
  }finally{unblockRead();unblockPost()}
});

test('uncertain durable storage asks for inspection; the only action is passive and leaves the original tool intact',async({page})=>{
  await page.clock.install({time:new Date('2026-03-10T12:00:02Z')});const f=await fixture(page,'verified');const receipt=page.waitForResponse(r=>new URL(r.url()).pathname===monitor);await page.goto('/#nutrition-recipes');await receipt;
  await page.getByText('Novi recept',{exact:true}).click();const title=page.getByLabel('Naziv',{exact:true});await title.fill('Nacrt prije provjere stanja');
  const original=page.url();const uncertain={workerState:'recovered',reason:'storage',storageState:'uncertain',restartPending:true};
  f.set('verified',uncertain);
  // Open the regular visible clock after the no-burst lower bound. No user operation is sent to Garmin.
  await page.clock.fastForward(16000);await page.evaluate(()=>window.dispatchEvent(new Event('dashboard:clock-minute')));
  const warning=page.getByRole('button',{name:'Otvori postavke za provjeru spremljenog stanja sinkronizacije'});
  await expect(warning).toBeVisible();await warning.click();
  const dlg=page.locator('dialog[open]');await expect(dlg.getByText('Dopuna je zaustavljena radi zaštite Garminovih ograničenja.')).toBeVisible();
  await expect(dlg.getByText(/Nije poznat ishod prethodnog zahtjeva/)).toBeVisible();await expect(dlg).not.toContainText('Sinkronizacija ponovno radi.');
  await expect(dlg.getByRole('button',{name:/Pokušaj ponovno|Ponovno pokreni sinkronizaciju/})).toHaveCount(0);expect(f.writes).toEqual([]);
  const read=dlg.getByRole('button',{name:'Provjeri stanje'});f.error(503);await read.click();await expect(dlg.getByText('Stanje sinkronizacije trenutačno nije dostupno.')).toBeVisible();
  await expect(warning).toHaveCount(1);f.error(200);f.set('verified',{reason:'storage',storageState:'retrying'});await read.click();
  await expect(dlg.getByText('Studio će ponovno pokušati spremiti stanje bez novog Garminova upita.')).toBeVisible();await expect(warning).toHaveCount(1);
  f.set('verified',{workerState:'running'});await read.click();await expect(warning).toHaveCount(0);expect(f.writes).toEqual([]);
  await page.keyboard.press('Escape');await expect(title).toHaveValue('Nacrt prije provjere stanja');expect(page.url()).toBe(original);
});

test('only a new durable account observation clears a rejection after the system clock steps backward',async({page})=>{
  const f=await fixture(page,'denied');await page.goto('/');await button(page).click();
  const dlg=page.locator('#v1-preferences'),read=dlg.getByRole('button',{name:'Provjeri stanje'});
  await expect(read).toBeEnabled();
  async function observe(state:string,checkedAt:number,sequence?:number){f.set(state,{session:{state,checkedAt,sequence}});await read.click();await expect(read).toBeEnabled()}
  await observe('denied',1700000300,5);await expect(button(page)).toHaveCount(1);
  await observe('verified',1700000700,5);await expect(button(page)).toHaveCount(1);
  await observe('verified',1700000000,6);await expect(button(page)).toHaveCount(0);await expect(dlg.getByText('Prijava je potvrđena pri zadnjoj provjeri.',{exact:false})).toBeVisible();
  await observe('denied',1700001000,5);await expect(button(page)).toHaveCount(0);
  await observe('wrong_profile',1700001001,7);await expect(button(page)).toHaveCount(1);
  await observe('verified',1700001003);await expect(dlg.getByText('Garmin račun ne odgovara ovoj arhivi.',{exact:false})).toBeVisible();expect(f.writes).toEqual([]);
});

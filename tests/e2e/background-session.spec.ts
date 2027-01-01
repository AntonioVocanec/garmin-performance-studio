import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {test, expect, chromium, type Page} from '@playwright/test';
import {dashboardPayload,mockDashboardApi,openRecipeIngredientPicker,setRecipePortions} from './fixtures';

async function suspend(page:Page){
  await page.evaluate(()=>{
    Object.defineProperty(document,'visibilityState',{configurable:true,value:'hidden'});
    Object.defineProperty(document,'hidden',{configurable:true,value:true});
    document.dispatchEvent(new Event('visibilitychange'));
  });
}
async function resume(page:Page){
  await page.evaluate(()=>{
    Reflect.deleteProperty(document,'visibilityState');Reflect.deleteProperty(document,'hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));
  });
}

test('return to new recipe retains ingredients and portions, including after document recreation',async({page,request})=>{
  const food='Sastojak '+crypto.randomUUID();
  expect((await request.post('/api/nutrition/foods',{headers:{'Idempotency-Key':crypto.randomUUID()},
    data:{name:food,source:'Test',nutrients:{kcal:55}}})).ok()).toBe(true);
  await mockDashboardApi(page);await page.goto('/#nutrition-recipes');
  await page.getByText('Novi recept',{exact:true}).click();
  const name=page.getByLabel('Naziv',{exact:true});
  await name.fill('Moj nespremljeni recept');await setRecipePortions(page,'3');
  const picker=await openRecipeIngredientPicker(page);await picker.getByRole('searchbox').fill(food);
  await page.getByRole('list',{name:'Pronađeni sastojci'}).getByRole('button').click();
  await page.getByLabel('Količina novog sastojka · g').fill('125');
  await page.getByRole('button',{name:'Dodaj sastojak',exact:true}).click();
  const writes:string[]=[];
  page.on('request',r=>{if(r.method()!=='GET'&&new URL(r.url()).pathname.includes('/api/nutrition'))writes.push(r.url())});
  for(const cold of [false,true]){
    await suspend(page);if(cold)await page.reload();else await resume(page);
    await expect(name).toBeVisible();await expect(name).toHaveValue('Moj nespremljeni recept');
    await expect(page.getByRole('button',{name:'Broj porcija · 3',exact:true})).toBeVisible();
    await expect(page.getByLabel('Količina · g',{exact:true}).first()).toHaveValue('125');
  }
  expect(writes).toEqual([]);
});

test('a profile draft survives reload while a historical date is temporary',async({page})=>{
  await page.clock.setFixedTime(new Date('2026-12-10T12:00:00Z'));
  await mockDashboardApi(page);await page.goto('/#nutrition-overview');
  await page.locator('#date').fill('2026-10-12');
  const trigger=page.getByRole('button',{name:'Profil i ciljevi prehrane'});await trigger.click();
  const dialog=page.getByRole('dialog',{name:'Profil i ciljevi prehrane'});
  const toggle=dialog.getByRole('switch').first();
  if(await toggle.getAttribute('aria-checked')==='true')await toggle.click();
  await dialog.getByLabel('Energija · kcal').fill('2427');
  const writes:string[]=[];page.on('request',r=>{if(r.method()==='PUT')writes.push(r.url())});
  for(const cold of [false,true]){
    await suspend(page);
    if(cold){
      await page.clock.setFixedTime(new Date('2026-12-11T12:00:00Z'));
      await page.reload();
    }else await resume(page);
    await expect(dialog).toBeVisible();await expect(dialog.getByLabel('Energija · kcal')).toHaveValue('2427');
    await expect(page.locator('#date')).toHaveValue(cold?'2026-12-11':'2026-10-12');
  }
  await dialog.press('Escape');await expect(trigger).toBeFocused();
  await page.reload();await expect(trigger).toBeVisible();await expect(dialog).toBeHidden();
  expect(writes).toEqual([]);
});

for(const module of ['overview','performance','nutrition','lab']){
  test(module+' retains each subtab through background and document restore',async({page})=>{
    test.setTimeout(120000);
    await mockDashboardApi(page);await page.goto('/#view-'+module);
    const dock=page.locator('.quick-nav');
    await expect(page.locator('#dashboard-tab-'+module)).toHaveAttribute('aria-selected','true');
    const links=dock.locator('a:visible');
    await expect(links).toHaveCount(({overview:5,performance:20,nutrition:4,lab:1})[module]!);
    const ids=await links.evaluateAll(list=>list.map(el=>el.getAttribute('href')!));
    if(module==='overview')expect(ids).toEqual(['#overview-today','#day-runna','#day-week','#day-flow','#day-movement']);
    for(const id of ids){
      await dock.locator('a[href="'+id+'"]').click();
      const before=await page.locator('#date').inputValue();
      await suspend(page);await resume(page);
      await expect(dock.locator('a[aria-current="location"]')).toHaveAttribute('href',id);
      await page.reload();
      await expect(page.locator('#dashboard-tab-'+module)).toHaveAttribute('aria-selected','true');
      await expect(dock.locator('a[aria-current="location"]')).toHaveAttribute('href',id);
      await expect(page.locator('#date')).toHaveValue(before);
    }
  });
}

test('recipe icon search survives a browser freeze and reload without replaying selection',async({page,browserName,context})=>{
  test.skip(browserName!=='chromium','CDP exposes the native Chromium freeze lifecycle.');
  await mockDashboardApi(page);await page.goto('/#nutrition-recipes');
  await page.getByText('Novi recept',{exact:true}).click();
  await page.getByRole('button',{name:/Odaberi ikonu recepta/}).click();
  const search=page.getByRole('searchbox',{name:'Pretraži ikone'});
  await search.fill('juha');
  const other=await context.newPage();await other.bringToFront();
  const cdp=await context.newCDPSession(page);
  await cdp.send('Page.setWebLifecycleState',{state:'frozen'});
  await cdp.send('Page.setWebLifecycleState',{state:'active'});
  await page.bringToFront();await expect(search).toHaveValue('juha');
  await page.reload();await expect(search).toBeVisible();await expect(search).toHaveValue('juha');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button',{name:/Odaberi ikonu recepta/})).toBeFocused();
});

test('each nutrition subsection and existing recovery links keep their V1 destination',async({page})=>{
  test.setTimeout(120000);
  await mockDashboardApi(page);
  await page.goto('/#nutrition-consumption');
  const report=page.getByRole('region',{name:'Potrošnja u 30 dana'});
  await expect(report).toBeVisible();
  await suspend(page);await resume(page);await page.reload();
  await expect(report).toBeVisible();
  await expect(page.locator('.quick-nav [aria-current=location]')).toHaveText('Zalihe');
  await expect(page.locator('.nutrition-subnav [aria-current=page]')).toHaveText('Potrošnja');
  await expect(page.getByRole('button',{name:'Popisi za kupovinu'})).toHaveCount(0);
  for(const key of ['recipes','ai-recipes','inventory','catalog','catalog-supplements','inventory-history']){
    await page.goto('/#nutrition-'+key);
    const current=page.locator('.nutrition-subnav'+' [aria-current=page]');
    await expect(current).toHaveAttribute('href','#nutrition-'+(key==='inventory'?'catalog':key));
    await suspend(page);await resume(page);await page.reload();
    await expect(current).toHaveAttribute('href','#nutrition-'+(key==='inventory'?'catalog':key));
  }
  for(const key of ['sleep','recovery','stress','baseline']){
    await page.goto('/#lab-recovery-panel-'+key);
    const section=page.locator(key==='sleep'?'#sleep-analysis':'#day-movement');
    await expect(section).toBeInViewport();
    await suspend(page);await resume(page);await page.reload();
    await expect(page.locator(key==='sleep'?'#dashboard-tab-performance':'#dashboard-tab-overview')).toHaveAttribute('aria-selected','true');
    await expect(section).toBeInViewport();
  }
});

test('journal input survives refresh and explicit device restore only for its owner and date',async({page})=>{
  const day='2026-10-25',draft='Privremena QA bilješka';
  await page.clock.setFixedTime(new Date(day+'T14:00:00+01:00'));
  const {journalWrites,lifeEventWrites}=await mockDashboardApi(page);
  let profile='a'.repeat(64);
  await page.route('**/api/dashboard?**',route=>{
    const data=dashboardPayload(new URL(route.request().url()).searchParams.get('date')!);
    Object.assign(data.normalized,{overviewScope:profile});
    return route.fulfill({json:data});
  });
  await page.route('**/api/source-refresh',r=>r.fulfill({json:{ok:true,enabled:false}}));
  await page.goto('/#daily-check-in');
  const write=page.locator('#v1-write'), note=page.locator('#v1-note'), date=page.locator('#date');
  const verify=async(expected:string)=>{
    await write.click();await expect(note).toBeEnabled();await expect(note).toHaveValue(expected);
  };
  await verify('');await note.fill(draft);
  await suspend(page);await resume(page);
  await expect(note).toHaveValue(draft);
  await page.getByRole('button',{name:'Sačuvaj skicu',exact:true}).click();
  await page.keyboard.press('Escape');
  const refreshed=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/dashboard');
  await page.locator('#refresh').click();await refreshed;
  await verify(draft);
  await page.locator('.device-sketch summary').click();
  await page.getByRole('button',{name:'Sačuvaj skicu na uređaju',exact:true}).click();
  await expect(page.locator('#v1-entry')).toContainText('Šifrirana skica');
  await suspend(page);await page.reload();await verify(draft);
  await page.keyboard.press('Escape');
  await date.fill('2025-01-03');await date.press('Tab');
  await expect(page.locator('#dashboard-view-overview')).toHaveAttribute('data-rendered-date','2025-01-03');
  await verify('');
  profile='b'.repeat(64);
  await page.reload();await expect(date).toHaveValue(day);await verify('');
  profile='a'.repeat(64);
  await page.reload();await verify(draft);
  expect(journalWrites).toEqual([]);expect(lifeEventWrites).toEqual([]);
});

// Use a disposable browser profile. The extension requests discard of the QA tab only.
test('Chromium discards the background tab and restores a recipe and a profile draft',async({browserName,baseURL},info)=>{
  test.skip(browserName!=='chromium','Native tab discard is exposed by Chromium.');
  const ext=info.outputPath('extension');
  await mkdir(ext,{recursive:true});
  await writeFile(path.join(ext,'manifest.json'),JSON.stringify({
    manifest_version:3,name:'QA tab lifecycle',version:'1.0',permissions:['tabs'],background:{service_worker:'worker.js'},
  }));
  await writeFile(path.join(ext,'worker.js'),'chrome.runtime.onInstalled.addListener(()=>{});');
  const browser=await chromium.launchPersistentContext(info.outputPath('profile'),{channel:'chromium',headless:true,
    viewport:{width:390,height:844},args:['--disable-extensions-except='+ext,'--load-extension='+ext]});
  try {
    const worker=browser.serviceWorkers()[0]??await browser.waitForEvent('serviceworker');
    let page=browser.pages()[0];await mockDashboardApi(page);
    for(const recipe of [true,false]){
      const url=baseURL+(recipe?'/#nutrition-recipes':'/#nutrition-overview');
      await page.goto(url);
      if(recipe){
        await page.getByText('Novi recept',{exact:true}).click();
        await page.getByLabel('Naziv',{exact:true}).fill('Povratak nakon odbacivanja');
      }else{
        await page.getByRole('button',{name:'Profil i ciljevi prehrane'}).click();
      }
      const discarded=await worker.evaluate(async url=>{
        const api=(globalThis as any).chrome.tabs;
        const target=(await api.query({})).find((tab:any)=>tab.url===url);
        const other=await api.create({active:true,url:'about:blank'});
        const result=await api.discard(target.id);
        await api.update(result.id,{active:true});await api.remove(other.id);
        return result.discarded;
      },url);
      expect(discarded).toBe(true);
      await expect.poll(()=>browser.pages().some(tab=>tab.url()===url)).toBe(true);
      page=browser.pages().find(tab=>tab.url()===url)!;
      await expect.poll(()=>page.evaluate(()=>Boolean((document as any).wasDiscarded)).catch(()=>false)).toBe(true);
      if(recipe)await expect(page.getByLabel('Naziv',{exact:true})).toHaveValue('Povratak nakon odbacivanja');
      else await expect(page.getByRole('dialog',{name:'Profil i ciljevi prehrane'})).toBeVisible();
    }
  }finally{await browser.close()}
});

test('refreshed training data keeps the selected run and its unsaved RPE note',async({page})=>{
  await mockDashboardApi(page);await page.goto('/#activity-details');
  const run=page.locator('.activity-select[data-activity-id="1001"]');
  await run.click();const notes=page.locator('#activity-rpe-note');
  await expect(page.locator('#activity-name')).toHaveText('Easy run');
  await notes.fill('Nacrt uz odabrano trčanje');
  const refreshed=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/dashboard');
  await page.locator('#refresh').click();await refreshed;
  await expect(run).toHaveAttribute('aria-pressed','true');
  await expect(notes).toHaveValue('Nacrt uz odabrano trčanje');
  await suspend(page);await page.reload();
  await expect(run).toHaveAttribute('aria-pressed','true');
  await expect(notes).toHaveValue('Nacrt uz odabrano trčanje');
});

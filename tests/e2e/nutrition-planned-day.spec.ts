import {expect, test, type Locator} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

// A local server may finish its midnight transaction just after the first read.
test.use({serviceWorkers:'block',timezoneId:'Europe/Zagreb'});

for (const width of [390,1440]) test('advance breakfast enters the new day exactly once at '+width+'px', async({page})=>{
  const tomorrow='2027-01-01', name='Pita od višanja (savijače)';
  const macros={kcal:'283',protein:'4',carbs:'50',fat:'7',fiber:'1.3'};
  const empty={kcal:null,protein:null,carbs:null,fat:null,fiber:null};
  const source={...macros,sourceKind:'recipe',comparableNutrients:macros};
  const pending={id:'planned',meal:'breakfast',name,quantity:'1',unit:'portion',quantityEditable:true,
    operation_id:null,nutrients:source,plan:{version:1,recipeVersionId:'v1',status:'planned'}};
  const posted={id:'logged',meal:'breakfast',name,quantity:'1',unit:'portion',quantityEditable:true,
    operation_id:'logged-op',nutrients:{...source,automaticPlan:true,stockShortages:[
      {name:'Višnje',quantity:'40',unit:'g'},{name:'Kore',quantity:'1',unit:'piece'}]}};
  const manual={id:'water',meal:'breakfast',name:'Mineralna voda',quantity:'200',unit:'ml',quantityEditable:true,
    operation_id:'logged-water',nutrients:{sourceKind:'food',kcal:'0',stockShortages:[
      {name:'Mineralna voda',quantity:'125',unit:'ml'}]}};
  let changed=false,after=0,mutations=0,version=1,ignore=true;
  await page.setViewportSize({width,height:844});
  await page.clock.setFixedTime(new Date('2026-12-31T22:59:50Z'));
  await mockDashboardApi(page);
  page.on('request',req=>{
    if(new URL(req.url()).pathname.startsWith('/api/nutrition/') && req.method()!=='GET')mutations++;
  });
  const profile=()=>({version,ignoreDiaryStockShortages:ignore});
  await page.route('**/api/nutrition/profile',r=>r.fulfill({json:{ok:true,data:profile()}}));
  await page.route('**/api/nutrition/profile/diary-stock',r=>{
    expect(r.request().method()).toBe('PUT');
    expect(r.request().postDataJSON()).toEqual({expectedVersion:version,ignoreDiaryStockShortages:!ignore});
    ignore=!ignore;version++;
    return r.fulfill({json:{ok:true,data:profile()}});
  });
  await page.route('**/api/nutrition/energy?**',r=>r.fulfill({json:{ok:true,data:{
    date:new URL(r.request().url()).searchParams.get('date'),status:'available',workoutStatus:'available',workouts:[]
  }}}));
  await page.route('**/api/nutrition/diary?**',r=>{
    const date=new URL(r.request().url()).searchParams.get('date');
    const chosen=date===tomorrow;
    const ready=chosen && changed && ++after>=2;
    const entries=chosen?(ready?[posted,manual]:[pending]):[];
    const nutrients=chosen?macros:empty;
    return r.fulfill({json:{ok:true,data:{date,complete:false,targets:{calories:2200},
      entries,nutrients,comparableNutrients:nutrients,micronutrients:[],mealPhotos:{},
      ...(chosen&&!ready?{recorded:{nutrients:empty,comparableNutrients:empty,micronutrients:[]}}:{})}}});
  });
  await page.goto('/#nutrition-overview');
  const calendar=page.getByRole('group',{name:'Datum dnevnika'});
  await expect(calendar.locator('time')).toHaveAttribute('datetime','2026-12-31');
  await calendar.getByRole('button',{name:'Sljedeći dan'}).click();
  const entry=page.getByRole('button',{name:'Detalji unosa · '+name});
  const summary=page.locator('.nutrition-day-summary');
  await expect(entry).toContainText('Planirano');
  await expect(summary).toContainText('Planirane porcije uračunat će se na datum obroka.');
  await expect(summary.locator('.donut strong').first()).not.toHaveText('283');
  changed=true;
  await page.clock.setFixedTime(new Date('2026-12-31T23:00:01Z'));
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await expect(entry).toHaveCount(1);
  await expect(entry).toContainText('Automatski iz plana');
  const water=page.getByRole('button',{name:'Detalji unosa · Mineralna voda'});
  await expect(water).toHaveCount(1);
  await expect(summary.locator('.donut strong').first()).toHaveText('283');
  await expect(summary).not.toContainText('Bez planiranih porcija');
  await expect(calendar.locator('time')).toContainText('Danas');
  expect(await entry.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
  const details=page.getByRole('dialog',{name:'Detalji unosa'});
  const warning=details.getByRole('region',{name:'Manjak zaliha pri unosu'});
  const settings=page.getByRole('dialog',{name:'Profil i ciljevi prehrane'});
  const toggle=settings.getByRole('switch',{name:'Zanemari upozorenje o preniskim zalihama'});
  // WebKit can revisit the diary fragment between press and release. Going
  // back to the toolbar must also replace a previous row's scroll offset.
  const pressWithFragment=async(button:Locator)=>{
    await button.hover();
    await page.mouse.down();
    await page.locator('#nutrition-overview').evaluate(root=>root.scrollIntoView({block:'start',behavior:'instant'}));
    await page.mouse.up();
  };
  const changePreference=async()=>{
    const profileButton=page.getByRole('button',{name:'Profil i ciljevi prehrane'});
    // After keyboard return, scroll back to the toolbar as a pointer user would.
    await page.mouse.move(width/2,365);
    await page.mouse.wheel(0,-2200);
    await expect(profileButton).toBeInViewport();
    await pressWithFragment(profileButton);
    await expect(settings).toBeVisible();
    const before=ignore;
    await toggle.press('Space');
    await expect(toggle).toHaveAttribute('aria-checked',String(!before));
    await settings.getByRole('button',{name:'Zatvori',exact:true}).click();
    await expect(settings).toBeHidden();
  };
  const verify=async(hidden:boolean)=>{
    const label='Zalihe su bile preniske';
    await expect(entry).toHaveAccessibleDescription(hidden?'Automatski iz plana':'Automatski iz plana '+label);
    await expect(water).toHaveAccessibleDescription(hidden?'':label);
    for(const row of [entry,water]){
      await expect(row.getByText(label,{exact:true})).toHaveCount(hidden?0:1);
      if(row===entry)await pressWithFragment(row);
      else await row.press('Enter');
      await expect(details).toBeVisible();
      if(hidden){
        await expect(warning).toHaveCount(0);
        await expect(details).not.toContainText('Što je nedostajalo');
      }else if(row===entry){
        await expect(warning).toContainText('Višnje · 40 g');
        await expect(warning).toContainText('Kore · 1 kom');
      }else{
        await expect(warning).toContainText('Mineralna voda · 125 ml');
      }
      await expect(details.getByRole('button',{name:'Evidentiraj kao pojedeno'})).toHaveCount(0);
      expect(await details.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
      await page.keyboard.press('Escape');
      await expect(details).toBeHidden();
    }
    await expect(summary.locator('.donut strong').first()).toHaveText('283');
  };
  await verify(true);
  expect(mutations).toBe(0);
  expect(after).toBe(2);
  await changePreference();
  await verify(false);
  await changePreference();
  await verify(true);
  expect(version).toBe(3);
  expect(mutations).toBe(2); // Only the two explicit profile changes.
});

import {expect,test} from '@playwright/test';
import {mockDashboardApi,dashboardPayload} from './fixtures';
test.use({serviceWorkers:'block'});
test('shared profile is local, responsive and opens the existing nutrition editor',async({browser,baseURL})=>{
 const mobile=await browser.newContext({viewport:{width:390,height:900},hasTouch:true,serviceWorkers:'block'});
 const desktop=await browser.newContext({viewport:{width:1366,height:900},serviceWorkers:'block'});
 try{
  const p=await mobile.newPage();await mockDashboardApi(p);
  await p.goto(baseURL+'/#view-profile');const scope=p.locator('#user-profile-root');
  await expect(scope.getByRole('heading',{name:'Osobni podaci'})).toBeVisible();await expect(scope.locator('.person-fields')).toBeVisible();
  await expect(scope.getByRole('heading',{name:'Prehrana i ciljevi'})).toBeVisible();
  await scope.getByRole('button',{name:'Uredi',exact:true}).click();
  await scope.getByLabel('Datum rođenja').fill('1996-07-12');await scope.getByRole('combobox',{name:'Spol',exact:true}).selectOption('male');await scope.getByLabel('Visina (cm)').fill('185');
  await scope.getByRole('button',{name:'Spremi',exact:true}).click();await expect(scope.locator('.person-fields')).toContainText('185 cm');
  await scope.getByRole('button',{name:'Dodaj mjerenje'}).click();await scope.getByLabel('Masa (kg)').fill('71.125');
  await scope.getByLabel('Datum mjerenja').fill('2026-12-24');await scope.getByLabel('Vrijeme (Zagreb)').fill('10:15');await scope.getByRole('button',{name:'Spremi',exact:true}).click();
  await expect(scope.locator('.person-weight')).toContainText('71,125');await expect(scope.locator('.person-weight')).toContainText('Ručni unos');
  expect(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
  const d=await desktop.newPage();await mockDashboardApi(d);await d.goto(baseURL+'/#view-profile');
  await expect(d.locator('#user-profile-root .person-fields')).toContainText('185 cm');await expect(d.locator('#user-profile-root .person-weight')).toContainText('71,125');
  expect(await d.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
  await p.locator('#user-profile-root').getByRole('button',{name:'Uredi ciljeve'}).click();
  await expect(p.locator('#dashboard-tab-nutrition')).toHaveAttribute('aria-selected','true');await expect(p.locator('dialog.nutrition-profile')).toBeVisible();
  await p.locator('dialog.nutrition-profile').press('Escape');
  await p.locator('#dashboard-tab-profile').click();await expect(scope.locator('.person-fields')).toContainText('185 cm');
  await p.locator('#user-profile-root').getByRole('button',{name:'Ručna mjerenja'}).click();await expect(scope.locator('.history-row')).toContainText('71,125');
  await scope.locator('.history-row').getByRole('button',{name:'Obriši ručno mjerenje'}).click();await scope.getByRole('button',{name:'Da, obriši'}).click();await expect(scope.locator('.history-row')).toHaveCount(0);
 }finally{await mobile.close();await desktop.close()}
});
test('VO2 no longer edits a separate age: opens shared profile and reads source date',async({page})=>{
 await mockDashboardApi(page);
 await page.route('**/api/dashboard?**',r=>{const day=new URL(r.request().url()).searchParams.get('date')!;const payload=dashboardPayload(day);Object.assign(payload.normalized.garminTraining.vo2Max,{history:[{date:day,value:60}],date:day,watchValue:60});return r.fulfill({json:payload})});
 await page.route('**/api/analytics/user-profile/reference?**',r=>{const day=new URL(r.request().url()).searchParams.get('date')!;return r.fulfill({json:{configured:true,profile:{sex:'male',bands:[{from:day,to:day,band:30}]}}})});
 await page.goto('/#vo2-max');const ratings=page.locator('#vo2-max-root .vo-ratings');await expect(ratings.getByRole('link',{name:'Otvori profil'})).toBeVisible();await expect(ratings.locator('[data-actual-class]')).toHaveAttribute('data-actual-class','superior');await expect(ratings.locator('.device-reference input')).toHaveCount(0);
 await ratings.getByRole('link',{name:'Otvori profil'}).click();await expect(page.locator('#dashboard-tab-profile')).toHaveAttribute('aria-selected','true');
});

test('current true date of VO2 observation selects the correct band even after a birthday',async({page})=>{
 await mockDashboardApi(page);await page.clock.setFixedTime(new Date('2026-07-12T12:00:00+02:00'));
 await page.route('**/api/dashboard?**',r=>{const day=new URL(r.request().url()).searchParams.get('date')!;const p=dashboardPayload(day);Object.assign(p.normalized.garminTraining.vo2Max,{history:[{date:'2026-07-11',value:60}],date:'2026-07-11',watchValue:60});return r.fulfill({json:p})});
 await page.route('**/api/analytics/user-profile/reference?**',r=>r.fulfill({json:{configured:true,profile:{sex:'male',bands:[{from:'2026-07-01',to:'2026-07-11',band:20},{from:'2026-07-12',to:'2026-07-12',band:30}]}}}));
 await page.goto('/#vo2-max');await expect(page.locator('#vo2-max-root .vo-ratings .shared-current')).toContainText('20–29');
});

test('Fitness Age uses the dated Garmin observation and BMI supports hover, keyboard and touch',async({browser,baseURL})=>{
 const profile={revision:'empty',personal:{birthDate:'1996-07-12',sex:'male',heightCm:180},age:30,reference:null,legacyReference:null,latestWeight:{date:'2026-12-24',weightKg:80,measuredAtMs:null,source:'garmin'},weightHistory:[],manualHistory:[],garminAvailable:true,fitnessAge:{date:'2026-12-23',years:22.916152801104626,source:'garmin'}};
 for(const mobile of [false,true]){
  const context=await browser.newContext({viewport:{width:mobile?390:1366,height:900},hasTouch:mobile,serviceWorkers:'block'});
  try{
   const p=await context.newPage();await p.clock.setFixedTime(new Date('2026-12-24T11:00:00+01:00'));
   await mockDashboardApi(p);await p.route('**/api/analytics/user-profile',r=>r.fulfill({json:profile}));
   await p.goto(baseURL+'/#view-profile');
   const fitness=p.locator('.person-fitness');await expect(fitness).toContainText('23 god.');await expect(fitness).toContainText('23. 12. 2026.');
   await expect(fitness).toContainText('Još nema današnjeg mjerenja.');
   const bmi=p.locator('.bmi-button'),range=p.locator('#profile-bmi-range');await expect(bmi).toContainText('24,7');await expect(range).toBeHidden();
   if(mobile){await bmi.tap();await expect(range).toBeVisible();await bmi.tap();await expect(range).toBeHidden();await bmi.tap();}
   else {await bmi.hover();await expect(range).toBeVisible();await p.locator('.person-head').first().hover();await expect(range).toBeHidden();await bmi.focus();await bmi.press('Enter');await expect(range).toBeVisible();}
   await expect(range).toContainText('18,5–<25');await expect(range).toContainText('mišićnu i masnu masu');
   expect(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
   const rect=await range.boundingBox();expect(rect!.x).toBeGreaterThanOrEqual(0);expect(rect!.x+rect!.width).toBeLessThanOrEqual(mobile?391:1367);
   profile.personal.heightCm=null as any;profile.fitnessAge=null as any;await p.reload();await expect(p.locator('.bmi-button')).toContainText('—');await expect(p.locator('.person-fitness')).toContainText('Nema potvrđenog podatka');
  }finally{await context.close()}
  profile.personal.heightCm=180;profile.fitnessAge={date:'2026-12-23',years:22.916152801104626,source:'garmin'};
 }
});

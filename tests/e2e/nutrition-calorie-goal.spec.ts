import { expect } from '@playwright/test';
import { isolatedTest as test } from './isolated-api';
import { mockDashboardApi } from './fixtures';

test.use({viewport:{width:390,height:844},serviceWorkers:'block'});

test('manual calorie goal survives Garmin mode and unavailable activity', async ({page,request})=>{
  await mockDashboardApi(page);
  await page.route('**/api/nutrition/energy?**',route=>route.fulfill({json:{ok:true,
    data:{date:new URL(route.request().url()).searchParams.get('date'),status:'unavailable',history:[]}}}));
  let calls=0;
  let active:number|null=350;
  await page.route('**/api/nutrition/profile/calorie-goal?**',route=>{
    calls++;
    const query=new URL(route.request().url()).searchParams;
    if(calls===2)expect(query.get('force')).toBe('true');
    return route.fulfill({json:{ok:true,data:{date:query.get('date'),status:active===null?'missingActivity':'available',
      restingCalories:2000,activeCalories:active,targetCalories:active===null?null:2000+active,
      daysUsed:7,provisional:true}}});
  });
  await page.goto('/#nutrition-overview');
  const dialog=page.locator('dialog.nutrition-profile');
  const show=()=>page.getByRole('button',{name:'Profil i ciljevi prehrane',exact:true}).click();
  await show();
  const toggle=dialog.getByRole('switch',{name:'Postavi automatski iz Garmina'});
  const manual=dialog.getByLabel('Energija · kcal',{exact:true});
  await expect(toggle).not.toBeChecked();
  await manual.fill('2200');
  expect(calls).toBe(0);
  await toggle.click();
  await expect(manual).toBeHidden();
  await expect(dialog.getByText('2.350 kcal',{exact:true})).toBeVisible();
  await expect(dialog.getByText('Privremeni dnevni cilj',{exact:true})).toBeVisible();
  active=null;
  await dialog.getByRole('button',{name:'Osvježi Garminov izračun'}).click();
  await expect(dialog.getByText('Čeka podatke',{exact:true})).toBeVisible();
  await expect(dialog.getByText('Ručni cilj · 2.200 kcal',{exact:false})).toBeVisible();
  const saved=page.waitForResponse(response=>response.request().method()==='PUT'&&response.url().endsWith('/nutrition/profile'));
  await dialog.getByRole('button',{name:'Spremi profil'}).click();
  expect((await (await saved).json()).data).toMatchObject({calorieGoalMode:'garmin',calories:'2200'});
  await expect(dialog).not.toHaveAttribute('open','');
  await page.reload();
  await show();
  await expect(toggle).toBeChecked();
  await toggle.click();
  await expect(manual).toHaveValue('2200');
  const out=page.waitForResponse(response=>response.request().method()==='PUT'&&response.url().endsWith('/nutrition/profile'));
  await dialog.getByRole('button',{name:'Spremi profil'}).click();
  expect((await (await out).json()).data).toMatchObject({calorieGoalMode:'manual',calories:'2200'});
  expect((await (await request.get('/api/nutrition/profile')).json()).data.calorieGoalMode).toBe('manual');
});

test('calorie percentages, gram adjustment and optional targets', async ({page,request})=>{
  await mockDashboardApi(page);
  await page.goto('/#nutrition-overview');
  const profile=page.locator('dialog.nutrition-profile');
  const open=()=>page.getByRole('button',{name:'Profil i ciljevi prehrane',exact:true}).click();
  await open();
  await profile.getByLabel('Energija · kcal',{exact:true}).fill('2000');
  await profile.getByLabel('Raspodjela makronutrijenata').selectOption('shares');
  await expect(profile.getByText('275 g',{exact:true})).toBeVisible();
  await expect(profile.getByText('125 g',{exact:true})).toBeVisible();
  await expect(profile.getByText('44 g',{exact:true})).toBeVisible();
  await profile.getByLabel('Masti · %').fill('19');
  await profile.getByRole('button',{name:'Spremi profil'}).click();
  await expect(profile.getByRole('alert')).toContainText('100 %');
  await profile.getByLabel('Masti · %').fill('20');
  await profile.getByRole('switch',{name:'Prati najmanji dnevni unos vlakana'}).check();
  await profile.getByLabel('Vlakna · g dnevno',{exact:true}).fill('30');
  await profile.getByLabel('Dodaj cilj za vitamin ili mineral').selectOption('vitamin-c');
  await profile.getByRole('button',{name:'Dodaj cilj',exact:true}).click();
  await profile.getByLabel('Vitamin C · mg').fill('95');
  await profile.getByRole('button',{name:'Spremi profil'}).click();
  await expect(profile).not.toHaveAttribute('open','');
  expect((await (await request.get('/api/nutrition/profile')).json()).data).toMatchObject({
    macroShares:{carbs:'55',protein:'25',fat:'20'},fiber:'30',micronutrientGoals:{'vitamin-c':'95'},
  });
  await open();
  await profile.getByLabel('Raspodjela makronutrijenata').selectOption('grams');
  await profile.getByLabel('Ugljikohidrati · g',{exact:true}).fill('350');
  await profile.getByLabel('Proteini · g',{exact:true}).fill('100');
  await profile.getByLabel('Masti · g',{exact:true}).fill('80');
  await expect(profile.getByText(/Prekoračenje · 520/)).toBeVisible();
  await profile.getByRole('button',{name:'Uskladi makronutrijente'}).click();
  await profile.getByRole('button',{name:'Primijeni raspodjelu'}).click();
  await expect(profile.getByText(/Preostalo za raspodjelu/)).toBeVisible();
  await profile.getByRole('switch',{name:'Prati najmanji dnevni unos vlakana'}).uncheck();
  await profile.getByRole('button',{name:'Spremi profil'}).click();
  await expect(profile).not.toHaveAttribute('open','');
  expect((await (await request.get('/api/nutrition/profile')).json()).data).toMatchObject({fiber:null,macroShares:null});
});

import {isolatedTest as test} from './isolated-api';
import {expect} from '@playwright/test';import {mockDashboardApi} from './fixtures';
for(const source of ['manual','automatic'] as const)test('macronutrient proposal cannot silently apply a superseded '+source+' calorie budget',async({page,request},info)=>{
 test.setTimeout(80000);await mockDashboardApi(page);let target=1600;let autoReads=0;let writes=0;
 page.on('request',r=>{if(r.method()==='PUT'&&r.url().endsWith('/api/nutrition/profile'))writes++});
 await page.route('**/api/nutrition/profile/calorie-goal?**',r=>{autoReads++;return r.fulfill({json:{ok:true,data:{date:new URL(r.request().url()).searchParams.get('date'),status:'available',restingCalories:1400,activeCalories:target-1400,targetCalories:target,daysUsed:7,provisional:false}}})});
 await page.goto('/#nutrition-overview');await expect(page.locator('.nutrition[aria-busy=false]')).toBeVisible({timeout:30000});
 const d=page.getByRole('dialog',{name:'Profil i ciljevi prehrane'});await page.getByRole('button',{name:'Profil i ciljevi prehrane'}).press('Enter');
 const en=d.getByLabel(/^Energija.*kcal$/),c=d.getByLabel(/^Ugljikohidrati.* g$/),p=d.getByLabel(/^Proteini.* g$/),f=d.getByLabel(/^Masti.* g$/),make=d.getByRole('button',{name:'Uskladi makronutrijente'}),apply=d.getByRole('button',{name:'Primijeni raspodjelu'});
 await d.getByLabel('Raspodjela makronutrijenata').selectOption('grams');await en.fill(source==='manual'?'1600':'2000');
 if(source==='automatic'){const loaded=page.waitForResponse(resp=>resp.url().includes('/profile/calorie-goal?'));await d.getByRole('switch',{name:'Postavi automatski iz Garmina'}).press('Enter');await loaded}
 await c.fill('300');await p.fill('100');await f.fill('100');await make.press('Enter');await expect(apply).toBeVisible();await expect(d.getByText(/Ugljikohidrati 192 g/)).toBeVisible();expect(writes).toBe(0);
 if(source==='manual')await en.fill('2000');else {target=2000;const refreshed=page.waitForResponse(resp=>resp.url().includes('/profile/calorie-goal?')&&resp.url().includes('force=true'));await d.getByRole('button',{name:/Osvje.i Garminov izra.un/}).press('Enter');await refreshed;await expect(d.getByText(/Prekora.enje.*500 kcal/)).toBeVisible();expect(autoReads).toBe(2)}
 const stale=await apply.isVisible();if(!stale)await make.press('Enter');await apply.press('Enter');
 const saved=page.waitForResponse(r=>r.request().method()==='PUT'&&r.url().endsWith('/api/nutrition/profile'));await d.getByRole('button',{name:'Spremi profil'}).press('Enter');expect((await saved).ok()).toBe(true);
 const stored=(await(await request.get('/api/nutrition/profile')).json()).data;
 await info.attach('confirmed budget and persisted daily macros',{contentType:'application/json',body:JSON.stringify({stale,source,target:2000,carbs:stored.carbs,protein:stored.protein,fat:stored.fat,calories:stored.calories,writes})});
 expect([stored.carbs,stored.protein,stored.fat]).toEqual(['240','80','80']);expect(stale).toBe(false);expect(writes).toBe(1);
});

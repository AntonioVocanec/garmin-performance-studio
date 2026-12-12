import {test, expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

test.use({serviceWorkers:'block'});

for (const scenario of ['incomplete-goal', 'changed-elsewhere', 'initial-error']) {
  test('diary started before the renderer handles '+scenario, async({page})=>{
    await mockDashboardApi(page);
    const errors:string[]=[];
    page.on('pageerror',e=>errors.push(e.message));
    const calls:string[]=[];
    let release!:()=>void;
    const pending=new Promise<void>(resolve=>{release=resolve});
    await page.route(/\/assets\/NutritionShell-[^/]+\.js$/, async r=>{
      await pending;
      await r.continue();
    });
    let count=0;
    await page.route('**/api/nutrition/profile',r=>{
      calls.push('profile');
      return r.fulfill({json:{ok:true,data:{version:1}}});
    });
    await page.route('**/api/nutrition/diary?**',r=>{
      calls.push('diary');
      const date=new URL(r.request().url()).searchParams.get('date');
      count++;
      if(scenario==='initial-error'&&count===1)return r.fulfill({status:503,json:{ok:false}});
      const nutrients={kcal:count===1?'401':'502',protein:'28',carbs:'70',fat:'13',fiber:'5'};
      return r.fulfill({json:{ok:true,data:{date,complete:false,entries:[],nutrients,comparableNutrients:nutrients,
        targets:{calories:scenario==='incomplete-goal'?null:2000,calorieGoalMode:'garmin'}}}});
    });
    try {
      await page.goto('/#nutrition-overview',{waitUntil:'commit'});
      await page.waitForFunction(()=>['diary','profile'].every(name=>performance.getEntriesByType('resource')
        .some(r=>new URL(r.name).pathname==='/api/nutrition/'+name)),null,{timeout:5000});
      expect(calls.slice().sort()).toEqual(['diary','profile']);
      await expect(page.locator('#startup-status')).toHaveCount(1);
      await expect(page.locator('.nutrition')).toHaveCount(0);
      if(scenario==='changed-elsewhere'){
        await page.evaluate(()=>window.dispatchEvent(new StorageEvent('storage',{
          key:'nutrition-daily-change-v1',newValue:JSON.stringify({key:'diary:*'}),
        })));
      }
    } finally {release()}
    if(scenario==='initial-error'){
      await expect(page.locator('#startup-status button')).toBeVisible();
      expect(count).toBe(1);
      await page.locator('#startup-status button').click();
    }
    await expect(page.getByRole('button',{name:'Dodaj unos · Ručak'})).toBeEnabled();
    await expect(page.getByRole('article',{name:'Energija'})).toContainText(scenario==='incomplete-goal'?'401':'502');
    expect(count).toBe(scenario==='incomplete-goal'?1:2);
    expect(errors).toEqual([]);
  });
}

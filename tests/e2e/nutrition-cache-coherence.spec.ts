import {test, expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

test('daily completion updates a second open diary and reuses the saved snapshot locally',async({page,context})=>{
 const other=await context.newPage();
 const date='2026-03-19';
 for(const tab of [page,other]){
   await mockDashboardApi(tab);
   await tab.route('**/api/nutrition/energy?**',r=>r.fulfill({json:{ok:true,data:{date:new URL(r.request().url()).searchParams.get('date'),status:'available',workoutStatus:'available',workouts:[]}}}));
   await tab.goto('/#nutrition-overview');
   await expect(tab.getByRole('button',{name:'Dodaj unos · Ručak'})).toBeVisible();
   await tab.locator('#date').fill(date);
   await tab.locator('#date').blur();
   await expect(tab.locator('.nutrition-toolbar time')).toHaveAttribute('datetime',date);
   await expect(tab.locator('.nutrition[aria-busy=false]')).toBeVisible();
   await expect(tab.getByRole('switch',{name:/^Dnevnik je (otvoren|potpun)$/})).toBeEnabled();
 }
 const toggle=page.getByRole('switch',{name:/^Dnevnik je (otvoren|potpun)$/});
 const prior=await toggle.getAttribute('aria-checked');
 let dailyGets=0;
 page.on('request',r=>{if(new URL(r.url()).pathname==='/api/nutrition/diary')dailyGets++});
 await toggle.click();
 const changed=prior==='true'?'false':'true';
 await expect(toggle).toHaveAttribute('aria-checked',changed);
 await expect(other.getByRole('switch',{name:/^Dnevnik je (otvoren|potpun)$/})).toHaveAttribute('aria-checked',changed);
 expect(dailyGets).toBe(0);
});

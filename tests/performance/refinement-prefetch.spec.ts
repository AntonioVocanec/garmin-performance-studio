import {test,expect} from '@playwright/test';
import {mockDashboardApi} from '../e2e/fixtures';
import fs from 'node:fs';

// Upper bound for local-only prefetch: return a completed adjacent-day snapshot immediately.
test('adjacent diary prefetch experiment',async({page,request})=>{
 test.setTimeout(120000);
 await mockDashboardApi(page);
 const snapshots=new Map<string,unknown>();
 await page.route('**/api/nutrition/diary?date=*',r=>{
   const d=new URL(r.request().url()).searchParams.get('date')!;
   return snapshots.has(d)?r.fulfill({json:snapshots.get(d)}):r.continue();
 });
 await page.route('**/api/nutrition/energy?**',async r=>{
   await new Promise(resolve=>setTimeout(resolve,200));
   return r.fulfill({json:{ok:true,data:{date:new URL(r.request().url()).searchParams.get('date'),status:'available',workoutStatus:'available',workouts:[]}}});
 });
 await page.goto('/#nutrition-overview');
 await expect(page.getByRole('button',{name:'Dodaj unos · Ručak'})).toBeVisible();
 for(let i=0;i<40;i++){
  const prefetch=i%2===0,month=1+Math.floor(i/20),num=1+(i%20);
  const day='2025-'+String(month).padStart(2,'0')+'-'+String(num).padStart(2,'0');
  if(prefetch){
    for(const delta of [0,1]){
     const d=day.slice(0,8)+String(num+delta).padStart(2,'0');
     snapshots.set(d,await (await request.get('/api/nutrition/diary?date='+d)).json());
    }
  }else snapshots.clear();
  const start=performance.now();
  await page.locator('#date').fill(day);
  await page.waitForFunction(()=>document.querySelector('.nutrition')?.getAttribute('aria-busy')==='false' && !!document.querySelector('[aria-label="Dodaj unos · Ručak"]')?.getClientRects().length);
  fs.appendFileSync('tmp/prefetch.jsonl',JSON.stringify({prefetch,ms:performance.now()-start})+'\n');
 }
});

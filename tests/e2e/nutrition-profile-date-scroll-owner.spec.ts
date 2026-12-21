import {test,expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

// Observes real ResizeObserver lifecycle. No callback delivery, scroll target,
// geometry, pointer or click is simulated. The selected-day response is deliberately gated.
for(const when of ['before release','after release'] as const)test('editing Nutrition day gives current Profile press ownership: selected diary fails '+when,async({page})=>{
 const d='2026-10-13',target='2026-10-12';let unblock!:()=>void;
 const gate=new Promise<void>(r=>unblock=r);let requests=0,mutations=0;
 await page.setViewportSize({width:1366,height:820});
 await page.clock.setFixedTime(new Date(d+'T11:00:00Z'));
 await page.addInitScript(()=>{
  const live=new Set<ResizeObserver>(),seen={count:0};
  const observe=ResizeObserver.prototype.observe,disconnect=ResizeObserver.prototype.disconnect,unobserve=ResizeObserver.prototype.unobserve;
  ResizeObserver.prototype.observe=function(el,opts){if(el.id==='dashboard-view-nutrition'){live.add(this);seen.count++}return observe.call(this,el,opts)};
  ResizeObserver.prototype.disconnect=function(){live.delete(this);return disconnect.call(this)};
  ResizeObserver.prototype.unobserve=function(el){if(el.id==='dashboard-view-nutrition')live.delete(this);return unobserve.call(this,el)};
  (window as any).qaAnchor=()=>[live.size,seen.count];
 });
 await mockDashboardApi(page);
 page.on('request',q=>{if(new URL(q.url()).pathname.startsWith('/api/nutrition/')&&q.method()!=='GET')++mutations});
 await page.route('**/api/nutrition/profile',r=>r.fulfill({json:{ok:true,data:{version:1,calorieGoalMode:'garmin'}}}));
 await page.route('**/api/nutrition/profile/calorie-goal?**',r=>r.fulfill({json:{ok:true,data:{date:new URL(r.request().url()).searchParams.get('date'),targetCalories:2444}}}));
 await page.route('**/api/nutrition/diary?**',async r=>{
  const date=new URL(r.request().url()).searchParams.get('date');if(date===target){++requests;await gate;return r.fulfill({status:503,json:{ok:false,error:'Synthetic selected diary unavailable'}})}
  const nutrients={kcal:null,protein:null,carbs:null,fat:null,fiber:null,sugars:null,addedSugars:null,saturatedFat:null};
  return r.fulfill({json:{ok:true,data:{date,complete:false,entries:[],nutrients,comparableNutrients:nutrients,carbComparison:'unavailable',fiberInfo:{covered:0,total:0,partial:false},mealPhotoGallery:{},mealPhotos:{},micronutrientGoals:{},micronutrients:[],targets:{calories:2333}}}});
 });
 const measure=()=>page.evaluate(()=>(window as any).qaAnchor());
 try{
  await page.goto('/?native-day=profile#nutrition-overview');
  const profile=page.getByRole('button',{name:'Profil i ciljevi prehrane'}),dialog=page.getByRole('dialog',{name:'Profil i ciljevi prehrane'}),date=page.locator('#date');
  const old=page.locator('#nutrition-nutrient-panel-energy');await expect(old).toContainText('2.333 kcal');await expect(profile).toBeEnabled();
  await expect.poll(async()=>(await measure())[0]).toBeGreaterThan(0);
  if(await date.evaluate(e=>(e as HTMLInputElement).type)==='text'){
   await date.click();await page.keyboard.press('Control+a');await page.keyboard.type(target,{delay:30});
  }else{
   // Native Chrome/Firefox date controls have separate fields; a centered click can select the year.
   const daySegment=await date.evaluate(()=>new Intl.DateTimeFormat(undefined,{year:'numeric',month:'numeric',day:'numeric'})
    .formatToParts(new Date(2026,9,13)).filter(part=>part.type!=='literal').findIndex(part=>part.type==='day'));
   expect(daySegment).toBeGreaterThanOrEqual(0);
   const bounds=(await date.boundingBox())!;
   await date.click({position:{x:12,y:Math.max(1,Math.floor(bounds.height/2))}});
   for(let i=0;i<3;i++)await page.keyboard.press('ArrowLeft');
   for(let i=0;i<daySegment;i++)await page.keyboard.press('ArrowRight');
   await page.keyboard.press('ArrowDown');
  }
  await expect(date).toHaveValue(target);
  const ownersAfterEdit=(await measure())[0];const b=(await profile.boundingBox())!,x=b.x+b.width/2,y=b.y+b.height/2;
  expect(await profile.evaluate((b,p)=>b.contains(document.elementFromPoint(p.x,p.y)),{x,y})).toBe(true);
  await page.mouse.move(x,y);await page.mouse.down();
  await expect.poll(()=>requests).toBe(1);
  if(when==='before release'){unblock();await expect(page.getByRole('alert').filter({hasText:'Synthetic selected diary unavailable'})).toBeVisible()}
  await expect(old).not.toContainText('2.333 kcal');await page.mouse.up();unblock();
  await expect(dialog).toBeVisible();await expect(page.locator('.nutrition-toolbar time')).toHaveAttribute('datetime',target);
  await page.keyboard.press('Escape');await expect(dialog).toBeHidden();await expect(profile).toBeFocused();
  expect(mutations).toBe(0);
  expect(ownersAfterEdit,'obsolete deep-link observer still owns the live reading position after the trusted date edit').toBe(0);
 }finally{unblock()}
});


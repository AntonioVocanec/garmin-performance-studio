import {test, expect, type Page} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

// No in-page event observers, synthetic focus, or screenshots between the first Tab and Enter.
const add=(page:Page)=>page.getByRole('button',{name:/^Dodaj unos/}).first();
const state=(page:Page)=>add(page).evaluate(e=>{
  const root=document.getElementById('app-content')!,s=root.getBoundingClientRect(),b=e.getBoundingClientRect();
  const x=b.x+b.width/2,y=b.y+b.height/2;
  return {focused:e===document.activeElement,visible:e.contains(document.elementFromPoint(x,y)),
    portion:Math.max(0,Math.min(innerHeight,s.bottom,b.bottom)-Math.max(0,s.top,b.top))/b.height,
    hash:location.hash,date:(document.querySelector('#date') as HTMLInputElement).value,
    y,top:root.scrollTop};
});
async function open(page:Page){
  await page.setViewportSize({width:390,height:844});await mockDashboardApi(page);
  await page.goto('/#nutrition-overview');await expect(add(page)).toBeAttached();
  await expect(page.locator('.nutrition')).toHaveAttribute('aria-busy','false');
}
async function tabToAdd(page:Page){
  const button=add(page);
  for(let n=0;n<100;n++){await page.keyboard.press('Tab');if(await button.evaluate(e=>document.activeElement===e))break;}
  await expect(button).toBeFocused();await expect.poll(async()=>{const v=await state(page);return v.visible&&v.portion>.95}).toBe(true);
}
for(const [width,height] of [[900,844],[844,390]])test('real keyboard reader keeps focused meal action across resize '+width+'x'+height,async({page})=>{
  const writes:string[]=[];page.on('request',req=>{if(!['GET','HEAD','OPTIONS'].includes(req.method()))writes.push(req.url())});
  await open(page);await tabToAdd(page);const before=await state(page);
  await page.setViewportSize({width,height});await page.waitForTimeout(600);
  const after=await state(page);expect(after.focused).toBe(true);expect(after.hash).toBe(before.hash);
  expect(after.date).toBe(before.date);expect(after.portion).toBeGreaterThan(.95);expect(after.visible).toBe(true);
  await page.keyboard.press('Enter');await expect(page.getByRole('dialog',{name:'Dodaj obrok',exact:true})).toBeVisible();
  await page.keyboard.press('Escape');await expect(page.locator('dialog:modal')).toHaveCount(0);expect(writes).toEqual([]);
});
test('a later genuine wheel relinquishes keyboard reading ownership',async({page})=>{
  await open(page);await tabToAdd(page);const keyboard=await state(page);await page.mouse.move(160,400);await page.mouse.wheel(0,-1500);
  await expect.poll(async()=>{const v=await state(page);return v.portion===0&&v.top<keyboard.top-200}).toBe(true);const before=await state(page);
  expect(before.portion).toBe(0);
  await page.setViewportSize({width:900,height:844});await page.waitForTimeout(600);
  const after=await state(page);expect(after.portion).toBe(0);expect(after.top).toBeLessThan(keyboard.top-180);expect(after.hash).toBe(before.hash);
});
test('unclaimed deep link still follows its real section and history',async({page})=>{
  await open(page);const innerLimit=200;const section=page.locator('#nutrition-overview'),offset=()=>section.evaluate(el=>el.getBoundingClientRect().top-document.getElementById('app-content')!.getBoundingClientRect().top);
  await expect.poll(async()=>{const v=await offset();return v>=-1&&v<innerLimit}).toBe(true);
  await page.setViewportSize({width:900,height:844});await expect.poll(async()=>{const v=await offset();return v>=-1&&v<innerLimit}).toBe(true);
  await page.locator('#dashboard-tab-lab').click();await expect(page.locator('#dashboard-tab-lab')).toHaveAttribute('aria-selected','true');
  await page.goBack();await expect(page).toHaveURL(/#nutrition-overview$/);await expect(page.locator('#dashboard-tab-nutrition')).toHaveAttribute('aria-selected','true');
  await expect(page.locator('dialog:modal')).toHaveCount(0);
});

// Cold entry: assert visibility before any resize, pointer, application pointer replay or
// screen capture. Fast successive Tabs and 95 ms pacing exercise the native focus scroll.
for(const inset of [0,44])for(const paced of [false,true])test('cold Nutrition first keyboard focus is visible '+inset+(paced?' paced':' fast'),async({page})=>{
  const writes:string[]=[];page.on('request',req=>{if(!['GET','HEAD','OPTIONS'].includes(req.method()))writes.push(req.url())});
  await page.setViewportSize({width:390,height:844});await mockDashboardApi(page);
  await page.goto('/#nutrition-overview');const button=add(page);await expect(button).toBeAttached();
  if(inset)await page.locator('.navigation-dock').evaluate((dock:HTMLElement)=>dock.style.setProperty('--dock-inset','44px'));
  for(let n=0;n<100;n++){
    await page.keyboard.press('Tab');
    if(await button.evaluate(e=>document.activeElement===e))break;
    if(paced)await page.waitForTimeout(95);
  }
  await expect(button).toBeFocused();
  await page.waitForTimeout(2400);
  const first=await state(page);
  expect(first.hash).toBe('#nutrition-overview');expect(first.focused).toBe(true);
  expect(first.portion).toBeGreaterThan(.95);expect(first.visible).toBe(true);
  await page.keyboard.press('Enter');await expect(page.getByRole('dialog',{name:'Dodaj obrok',exact:true})).toBeVisible();
  await page.keyboard.press('Escape');await expect(page.locator('dialog:modal')).toHaveCount(0);expect(writes).toEqual([]);
});

import {test,expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

for(const inset of [0,44])test('Escape after a sighted primary click on a keyboard-owned Add returns a visible same control, inset '+inset,async({page,browserName})=>{
  await page.setViewportSize({width:390,height:844});await mockDashboardApi(page);
  const writes:string[]=[];page.on('request',r=>{if(!['GET','HEAD','OPTIONS'].includes(r.method()))writes.push(r.method())});
  const add=page.getByRole('button',{name:/^Dodaj unos/}).first(),dialog=page.getByRole('dialog',{name:'Dodaj obrok',exact:true});
  await page.goto('/#nutrition-overview');await expect(add).toBeAttached();
  if(inset)await page.locator('.navigation-dock').evaluate((e:HTMLElement,n)=>e.style.setProperty('--dock-inset',n+'px'),inset);
  if(browserName==='webkit'){for(let i=0;i<17;i++)await page.keyboard.press('Tab')}
  else{for(let i=0;i<150;i++){await page.keyboard.press('Tab');if(await add.evaluate(e=>document.activeElement===e))break}}
  await expect(add).toBeFocused();await page.waitForTimeout(2400);
  const point=()=>add.evaluate(e=>{const b=e.getBoundingClientRect(),x=b.x+b.width/2,y=b.y+b.height/2;return {x,y,h:innerHeight,hit:e.contains(document.elementFromPoint(x,y)),key:e===document.activeElement&&e.matches(':focus-visible'),hash:location.hash,date:(document.querySelector('#date') as HTMLInputElement).value}});
  const before=await point();expect(before.h).toBe(844);expect(before.key&&before.hit).toBe(true);
  await page.setViewportSize({width:390,height:763});await page.waitForTimeout(2400);
  const p=await point();expect(p.h).toBe(763);expect(p.key&&p.hit).toBe(true);
  await page.mouse.move(p.x,p.y);await page.mouse.down();await page.waitForTimeout(140);await page.mouse.up();
  await expect(dialog).toBeVisible();await page.waitForTimeout(1400);await page.keyboard.press('Escape');
  await expect(page.locator('dialog:modal')).toHaveCount(0);
  for(const ms of [650,1850]){await page.waitForTimeout(ms);const after=await point();expect(after.key&&after.hit).toBe(true);expect(after.hash).toBe(before.hash);expect(after.date).toBe(before.date)}
  await page.keyboard.press('Enter');await expect(dialog).toBeVisible();await page.keyboard.press('Escape');expect(writes).toEqual([]);
});


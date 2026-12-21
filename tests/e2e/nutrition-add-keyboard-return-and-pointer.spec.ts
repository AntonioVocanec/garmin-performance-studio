import {test, expect, type Locator, type Page} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

async function open(page: Page, inset: number) {
  await page.setViewportSize({width:390,height:844}); await mockDashboardApi(page);
  await page.goto('/#nutrition-overview');
  const add=page.getByRole('button',{name:/^Dodaj unos/}).first(); await expect(add).toBeAttached();
  if(inset)await page.locator('.navigation-dock').evaluate((dock:HTMLElement)=>dock.style.setProperty('--dock-inset','44px'));
  for(let n=0;n<115;n++){await page.keyboard.press('Tab');if(await add.evaluate(el=>el===document.activeElement))break;}
  await expect(add).toBeFocused(); await page.waitForTimeout(2400); return add;
}
const point=(add:Locator)=>add.evaluate(el=>{
  const b=el.getBoundingClientRect(),x=b.x+b.width/2,y=b.y+b.height/2;
  return {x,y,hit:el.contains(document.elementFromPoint(x,y)),key:el===document.activeElement&&el.matches(':focus-visible'),hash:location.hash,date:(document.querySelector('#date') as HTMLInputElement).value};
});
for(const inset of [0,44])test('Escape from keyboard-opened Add returns a visible usable trigger: '+inset,async({page})=>{
  const add=await open(page,inset),before=await point(add);expect(before.key&&before.hit).toBe(true);
  await page.keyboard.press('Enter');const dialog=page.getByRole('dialog',{name:'Dodaj obrok',exact:true});await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');await expect(page.locator('dialog:modal')).toHaveCount(0);
  for(const height of [844,763]){
    if(height===763)await page.setViewportSize({width:390,height});
    await page.waitForTimeout(650);const after=await point(add);expect(after.key&&after.hit).toBe(true);expect(after.hash).toBe(before.hash);expect(after.date).toBe(before.date);
  }
  await page.keyboard.press('Enter');await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');await expect(page.locator('dialog:modal')).toHaveCount(0);
});
for(const drag of [false,true])test('primary mouse at focused meal Add keeps native click or natural cancel: '+drag,async({page})=>{
 const add=await open(page,44);await page.setViewportSize({width:390,height:763});await page.waitForTimeout(2400);const pos=await point(add);expect(pos.hit&&pos.key).toBe(true);
 await page.mouse.move(pos.x,pos.y);await page.mouse.down();if(drag)await page.mouse.move(12,180,{steps:8});await page.waitForTimeout(140);await page.mouse.up();
 if(!drag){await expect(page.getByRole('dialog',{name:'Dodaj obrok',exact:true})).toBeVisible();await page.keyboard.press('Escape');}
 await expect(page.locator('dialog:modal')).toHaveCount(0);
});

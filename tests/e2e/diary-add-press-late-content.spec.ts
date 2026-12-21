import {test,expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';
// Place the first real button in view without a wheel/Tab gesture (e.g. a browser reveal).
// Deliver the app's normal late content notification while the physical pointer is down.
test('a late dashboard refresh must not steal an actual visible diary Add press',async({page})=>{
 await page.setViewportSize({width:390,height:844});await mockDashboardApi(page);
 const writes:string[]=[];page.on('request',req=>{if(!['GET','HEAD','OPTIONS'].includes(req.method()))writes.push(req.method())});
 await page.goto('/#nutrition-overview');await expect(page.locator('#startup-status')).toBeHidden();
 const add=page.getByRole('button',{name:/^Dodaj unos/}).first(),pane=page.locator('#app-content');
 await page.locator('.navigation-dock').evaluate(e=>(e as HTMLElement).style.setProperty('--dock-inset','44px'));
 await expect(add).toBeVisible();await page.waitForTimeout(300);
 const point=await add.evaluate(el=>{el.scrollIntoView({block:'center',behavior:'instant'});const b=el.getBoundingClientRect();return {x:b.x+b.width/2,y:b.y+b.height/2}});
 await page.mouse.move(point.x,point.y);
 await add.evaluate((el,p)=>{(window as any).__crossAdd={hit:el.contains(document.elementFromPoint(p.x,p.y)),trustedDown:false,upStayed:false};el.addEventListener('pointerdown',e=>{(window as any).__crossAdd.trustedDown=e.isTrusted},{once:true});window.addEventListener('pointerup',e=>{(window as any).__crossAdd.upStayed=e.isTrusted&&el.contains(e.target as Node)},{once:true,capture:true});},point);
 expect(await page.evaluate(()=>(window as any).__crossAdd.hit)).toBe(true);
 await page.mouse.down();expect(await page.evaluate(()=>(window as any).__crossAdd.trustedDown)).toBe(true);
 await page.evaluate(async()=>{window.dispatchEvent(new Event('dashboard:content-updated'));for(let i=0;i<5;i++)await new Promise<void>(ok=>requestAnimationFrame(()=>ok()))});
 await page.mouse.up();
 expect(await page.evaluate(()=>(window as any).__crossAdd.upStayed)).toBe(true);
 await expect(page.getByRole('dialog',{name:'Dodaj obrok',exact:true})).toBeVisible();
 await page.keyboard.press('Escape');await expect(page.locator('dialog:modal')).toHaveCount(0);expect(writes).toEqual([]);
});

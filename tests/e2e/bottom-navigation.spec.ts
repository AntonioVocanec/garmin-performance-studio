import {test, expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

for (const [width,height] of [[320,740],[360,800],[390,844],[430,932],[768,1024],[1366,768],[1920,1080]]) {
 test(`bottom navigation at ${width}x${height}`,async({page},info)=>{
  await page.setViewportSize({width,height});
  await page.emulateMedia({reducedMotion:'reduce'});
  await mockDashboardApi(page);
  await page.goto('/?navigation=test');
  const dock=page.locator('.navigation-dock'),tabs=dock.getByRole('tab');
  await expect(tabs).toHaveCount(4);
  for(const tab of await tabs.all()){
   expect(await tab.evaluate(el=>{
    const text=document.createRange();text.selectNodeContents(el.lastChild!);
    const label=text.getBoundingClientRect(),target=el.getBoundingClientRect();
    const dock=el.closest('.navigation-dock')!.getBoundingClientRect();
    return label.left>=target.left && label.right<=target.right && target.left>=dock.left && target.right<=dock.right;
   })).toBe(true);
   await tab.click();
   await expect(tab).toHaveAttribute('aria-selected','true');
   for(const link of await dock.getByRole('link').all()){
    await link.click();
    await expect(link).toHaveAttribute('aria-current','location');
    const box=await link.boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(44);
   }
  }
  await tabs.nth(0).click();await tabs.nth(0).press('ArrowRight');
  await expect(tabs.nth(1)).toBeFocused();
  await tabs.nth(0).click();
  const links=dock.getByRole('link');
  await links.first().click();await dock.getByRole('link',{name:'Trening',exact:true}).click();
  const heading=page.locator('#day-runna').first();
  await expect(heading).toBeVisible();
  await expect(heading).toContainText('Runna');
  if(width===390 || width===1366){
   await heading.scrollIntoViewIfNeeded();
   await page.screenshot({path:info.outputPath('trening-'+width+'.png'),animations:'disabled'});
  }
  const hash=await page.evaluate(()=>location.hash);
  await page.goBack();await expect(links.first()).toHaveAttribute('aria-current','location');
  await page.goForward();await page.reload();
  await expect(page).toHaveURL(new RegExp(hash+'$'));
  await expect(dock.getByRole('link',{name:'Trening',exact:true})).toHaveAttribute('aria-current','location');
  expect(new URL(page.url()).searchParams.get('navigation')).toBe('test');
  // A restored hash can precede the day content and its final scroll height.
  await expect(page.locator('#startup-status')).toHaveCount(0);
  await expect(heading).toBeVisible();
  await expect(page.locator('#dashboard-view-overview')).toHaveAttribute('data-ready-state','ready');
  await page.locator('#app-content').focus();
  await page.keyboard.press('Control+End');
  await expect.poll(()=>page.locator('#app-content').evaluate(e=>e.scrollHeight-e.scrollTop-e.clientHeight)).toBeLessThan(2);
  expect(await page.evaluate(()=>window.scrollY)).toBe(0);
  await expect(links.last()).toHaveAttribute('aria-current','location');
  await tabs.nth(1).click();await tabs.nth(0).click();
  await expect(dock.getByRole('link',{name:'Ciljevi',exact:true})).toHaveAttribute('aria-current','location');
  await expect.poll(()=>page.locator('#app-content').evaluate(e=>e.scrollHeight-e.scrollTop-e.clientHeight)).toBeLessThan(2);
  const rect=await dock.boundingBox();
  expect(rect!.y+rect!.height).toBeLessThanOrEqual(height);
  expect(rect!.y+rect!.height).toBeCloseTo(height,0);
  expect(rect!.x).toBe(0);expect(rect!.width).toBe(width);
  expect(await page.locator('main.shell > .dashboard-view:visible').evaluate(e=>e.getBoundingClientRect().bottom)).toBeLessThanOrEqual(rect!.y);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  await links.first().click();await page.evaluate(()=>document.getElementById('app-content')!.scrollTo(0,0));
  await page.screenshot({path:info.outputPath('navigation.png'),animations:'disabled'});
 });
}

test('keyboard viewport, safe inset and modal layering',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 await mockDashboardApi(page);await page.goto('/#nutrition-overview');
 const dock=page.locator('.navigation-dock');
 await expect(dock).toBeVisible();
 await page.evaluate(()=>document.querySelector<HTMLElement>('.navigation-dock')!.style.setProperty('--dock-inset','44px'));
 expect(await dock.evaluate(e=>innerHeight-e.querySelector('.dashboard-tabs')!.getBoundingClientRect().bottom)).toBeCloseTo(44,0);
 await page.getByRole('button',{name:/^Dodaj unos · /}).first().click();
 const dialog=page.getByRole('dialog',{name:'Dodaj obrok',exact:true});
 await expect(dialog).toBeVisible();
 const root=page.locator('#app-content');
 const position=await root.evaluate(el=>el.scrollTop);
 await page.mouse.move(2,2);await page.mouse.wheel(0,600);
 expect(await root.evaluate(el=>el.scrollTop)).toBe(position);
 await expect(dialog.getByRole('button',{name:'Potvrdi unos'})).toBeInViewport();
 await dialog.press('Escape');
 await page.locator('#date').focus();
 await page.evaluate(()=>{
  Object.defineProperty(visualViewport!,'height',{configurable:true,value:440});
  visualViewport!.dispatchEvent(new Event('resize'));
 });
 await expect(dock).toBeHidden();
 await page.evaluate(()=>{
  Reflect.deleteProperty(visualViewport!,'height');
  visualViewport!.dispatchEvent(new Event('resize'));
 });
 await expect(dock).toBeVisible();
});

test('enlarged labels and rotating the viewport keep navigation reachable',async({page})=>{
 await mockDashboardApi(page);
 await page.goto('/?mode=qa#lab-recovery-panel-baseline');
 const root=page.locator('#app-content'),dock=page.locator('.navigation-dock');
 await expect(page).toHaveURL(/#day-measurements$/);
 await expect(page.locator('#day-measurements')).toBeVisible();
 await page.addStyleTag({content:'.navigation-dock :is(button,a){font-size:1.55rem!important}'});
 for(const viewport of [{width:320,height:740},{width:740,height:320}]){
  await page.setViewportSize(viewport);
  const bar=await dock.boundingBox(),content=await root.boundingBox();
  expect(Math.abs(content!.y+content!.height-bar!.y)).toBeLessThan(1);
  expect(await root.evaluate(el=>el.clientHeight)).toBeGreaterThan(60);
  for(const tab of await dock.getByRole('tab').all()) {
   expect(await tab.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
  }
  await dock.getByRole('link',{name:'Ciljevi'}).click();
  await expect(dock.getByRole('link',{name:'Ciljevi'})).toBeInViewport({ratio:.98});
 }
});

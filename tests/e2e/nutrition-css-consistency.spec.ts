import {expect,test} from '@playwright/test';
import {mockDashboardApi} from './fixtures';
const views=[['overview','Moj dan'],['trends','Trendovi prehrane'],['catalog','Zalihe namirnica'],['catalog-supplements','Zalihe dodataka prehrani'],['inventory-history','Povijest zaliha'],['consumption','Potrošnja zaliha'],['recipes','Moji recepti'],['ai-recipes','AI recepti'],['prep','Meal Prep'],['portions','Gotove porcije']] as const;
for(const width of [320,390,1366])test('nutrition design contract at '+width+'px across all sections',async({page},info)=>{
 await mockDashboardApi(page);await page.setViewportSize({width,height:900});await page.goto('/#nutrition-overview');
 const root=page.locator('.nutrition');
 for(const [slug,title] of views){
  await page.evaluate(slug=>location.hash='nutrition-'+slug,slug);
  await expect(root.getByRole('heading',{name:title,level:2,exact:true})).toBeVisible();
  await expect.poll(()=>root.evaluate(el=>{
    const c=getComputedStyle(el);
    return {
      touch:c.getPropertyValue('--nutrition-touch').trim(),
      control:c.getPropertyValue('--studio-ui-radius-control').trim(),
      radius:c.getPropertyValue('--nutrition-radius-control').trim(),
      panel:c.getPropertyValue('--nutrition-panel-padding').trim(),
    };
  })).toEqual({touch:'44px',control:'9px',radius:'9px',panel:'16px'});
  await expect.poll(()=>page.locator('#app-content').evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
  const nav=root.locator('.nutrition-subnav');if(await nav.count()){
    const links=nav.locator('a');for(const link of await links.all()){const box=await link.boundingBox();expect(box?.height).toBeGreaterThanOrEqual(44);expect(box?.width).toBeGreaterThanOrEqual(44)}
    await expect.poll(()=>nav.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
  }
  // Capture anonymised test fixtures, not the live diary.
  if(width!==320)await root.screenshot({path:info.outputPath(slug+'-'+width+'.png'),animations:'disabled'});
 }
});

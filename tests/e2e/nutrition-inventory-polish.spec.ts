import { expect, test } from '@playwright/test';
import { mockDashboardApi } from './fixtures';

test('nutrition profile belongs to Moj dan and receiving food stays in stock', async ({page}, info)=>{
 await mockDashboardApi(page);
 const profile=page.getByRole('button',{name:'Profil i ciljevi prehrane',exact:true});
 await page.goto('/#nutrition-overview');
 await expect(page.getByRole('heading',{name:'Dnevnik prehrane',exact:true})).toBeVisible();
 await expect(profile).toHaveCount(1);
 await expect(profile).toHaveText('⚙');
 const paths=[
  ['trends','Trendovi prehrane'], ['consumption','Potrošnja zaliha'],
  ['recipes','Recepti'], ['ai-recipes','AI recepti'], ['prep','Meal Prep'], ['portions','Gotove porcije'],
  ['inventory','Zalihe'], ['shopping','Kupovina'], ['catalog','Katalog namirnica'], ['inventory-history','Povijest inventara'],
 ] as const;
 for(const [section,title] of paths){
  await page.evaluate(id=>location.hash='nutrition-'+id,section);
  await expect(page.getByRole('heading',{name:title,level:2,exact:true})).toBeVisible();
  await expect(profile).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Osvježi prehranu',exact:true})).toHaveCount(1);
 }

 await page.evaluate(()=>location.hash='nutrition-inventory');
 const receive=page.getByRole('button',{name:'Zaprimi namirnicu',exact:true});
 const receipt=page.getByRole('dialog',{name:'Prijem namirnica',exact:true});
 for(const width of [320,390,1366]){
  await page.setViewportSize({width,height:844});
  await expect(receive).toBeEnabled();
  await expect(receive.locator('svg')).toHaveAttribute('aria-hidden','true');
  await expect(page.getByRole('heading',{name:'Dodaci prehrani',exact:true})).toBeVisible();
  expect(await page.locator('#app-content').evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
  if(width!==320 && info.project.name==='chromium') await page.screenshot({path:info.outputPath('zalihe-'+width+'.png')});
  await receive.press('Enter');
  await expect(receipt.getByLabel('Pronađi namirnicu')).toBeFocused();
  await expect(receipt.getByRole('button',{name:'Potvrdi prijem'})).toBeDisabled();
  expect(await receipt.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
  if(width!==320 && info.project.name==='chromium') await page.screenshot({path:info.outputPath('prijem-'+width+'.png')});
  await page.keyboard.press('Escape');
  await expect(receipt).toBeHidden();
  await expect(receive).toBeFocused();
 }

 await page.locator('.quick-nav a[href="#nutrition-overview"]').click();
 await expect(profile).toHaveCount(1);
 await profile.press('Enter');
 const settings=page.getByRole('dialog',{name:'Profil i ciljevi prehrane'});
 await expect(settings.getByRole('switch',{name:'Ignoriraj zalihe suplemenata'})).toBeVisible();
 await page.keyboard.press('Escape');
 await expect(profile).toBeFocused();
});

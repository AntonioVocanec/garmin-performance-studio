import { expect, test } from '@playwright/test';
import { mockDashboardApi } from './fixtures';

test('Moj dan handles creation and the catalog only replenishes selected foods', async ({page}, info)=>{
 await mockDashboardApi(page);
 await page.route('**/api/nutrition/foods',route=>route.fulfill({json:{ok:true,data:[
  {id:'rice',name:'Riža',unit:'g',nutrients:{kcal:'350'},minimumQuantity:'0'},
 ]}}));
 await page.route('**/api/nutrition/inventory',route=>route.fulfill({json:{ok:true,data:[]}}));
 const profile=page.getByRole('button',{name:'Profil i ciljevi prehrane',exact:true});
 await page.goto('/#nutrition-overview');
 await expect(page.getByRole('heading',{name:'Dnevnik prehrane',exact:true})).toBeVisible();
 await expect(profile).toHaveCount(1);
 await expect(profile).toHaveText('⚙');
 const paths=[
  ['trends','Trendovi prehrane'], ['consumption','Potrošnja zaliha'],
  ['recipes','Moji recepti'], ['ai-recipes','AI recepti'], ['prep','Meal Prep'], ['portions','Gotove porcije'],
  ['inventory','Zalihe namirnica'], ['shopping','Potrošnja zaliha'], ['catalog','Zalihe namirnica'], ['catalog-supplements','Zalihe dodataka prehrani'], ['inventory-history','Povijest zaliha'],
 ] as const;
 for(const [section,title] of paths){
  await page.evaluate(id=>location.hash='nutrition-'+id,section);
  await expect(page.getByRole('heading',{name:title,level:2,exact:true})).toBeVisible();
  await expect(profile).toHaveCount(0);
  const localRefresh=['prep','portions','inventory-history'].includes(section);
  await expect(page.getByRole('button',{name:'Osvježi prehranu',exact:true})).toHaveCount(localRefresh?1:0);
  await expect(page.getByRole('button',{name:'Osvježi podatke',exact:true})).toBeVisible();
 }

 await page.evaluate(()=>location.hash='nutrition-inventory');
 const receive=page.getByRole('button',{name:'Radnje namirnice: Riža',exact:true});
 await expect(page.getByRole('button',{name:'Zaprimi namirnicu'})).toHaveCount(0);
 await expect(page.getByText('Nova namirnica',{exact:true})).toHaveCount(0);
 await expect(page.locator('.nutrition')).not.toContainText('Provjereni nutritivni izvori');
 await expect(page.locator('.nutrition-subnav [aria-current=page]')).toHaveText('Namirnice');
 await expect(page.locator('a[href="#nutrition-inventory"]')).toHaveCount(0);
 await expect(page.locator('.catalog-description')).toContainText('Radnje: ⋮ ili dugi pritisak.');
 const receipt=page.getByRole('dialog',{name:'Prijem namirnica',exact:true});
 for(const width of [320,390,1366]){
  await page.setViewportSize({width,height:844});
  await expect(receive).toBeEnabled();
  await expect(page.locator('.catalog-description')).toContainText('Radnje: ⋮ ili dugi pritisak.');
  await expect(page.getByRole('heading',{name:'Zalihe namirnica',level:2})).toBeVisible();
  expect(await page.locator('#app-content').evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
  if(width!==320 && info.project.name==='chromium') await page.screenshot({path:info.outputPath('zalihe-'+width+'.png')});
  await receive.press('Enter');
  await page.getByRole('dialog',{name:'Radnje namirnice'}).getByRole('button',{name:'Dopuni',exact:true}).click();
  await expect(receipt.getByLabel('Količina za prijem · g')).toBeFocused();
  await expect(receipt.getByRole('searchbox')).toHaveCount(0);
  await expect(receipt).toContainText('Riža');
  await expect(receipt.getByLabel('Količina za prijem · g')).toHaveAttribute('required','');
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

test('stock and kitchen subnavigation stays readable and follows the selected page', async ({page}, info)=>{
 await mockDashboardApi(page);
 const cases = [
  {group:'Zalihe', start:'catalog', links:[
   ['Namirnice','catalog'], ['Dodaci','catalog-supplements'], ['Potrošnja','consumption'], ['Povijest','inventory-history'],
  ]},
  {group:'Recepti', start:'recipes', links:[['Moji recepti','recipes'], ['AI recepti','ai-recipes']]},
 ] as const;
 for(const width of [320,360,380,390,1366]){
  await page.setViewportSize({width,height:844});
  for(const {group,start,links} of cases){
   await page.goto('/#nutrition-'+start);
   const nav=page.getByRole('navigation',{name:'Odjeljci · '+group,exact:true});
   const current=nav.locator('[aria-current="page"]');
   await expect(nav.getByRole('link')).toHaveText(links.map(([label])=>label));
   await expect(current).toHaveText(links[0][0]);
   const bounds=await nav.evaluate(el=>el.getBoundingClientRect().toJSON());
   if(start==='catalog'){
    expect(await nav.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
    const rows=await nav.getByRole('link').evaluateAll(nodes=>nodes.map(el=>el.getBoundingClientRect().top));
    expect(new Set(rows).size).toBe(1);
   }
   for(const [label,slug] of links){
    const link=nav.getByRole('link',{name:label,exact:true});
    // Firefox's protocol can lose a fraction of a pixel when subtracting screen coordinates.
    const item=await link.evaluate(el=>el.getBoundingClientRect().toJSON());
    expect(item.width).toBeGreaterThanOrEqual(44);
    expect(item.height).toBeGreaterThanOrEqual(44);
    expect(item.x).toBeGreaterThanOrEqual(bounds.x);
    expect(item.right).toBeLessThanOrEqual(bounds.right+1);
    await link.press('Enter');
    await expect(current).toHaveText(label);
    const description=page.locator('.nutrition-toolbar .catalog-description');
    if(slug==='consumption')await expect(description).toContainText('30 dana do odabranog datuma');
    if(slug==='inventory-history')await expect(description).toContainText('Promjene se mogu poništiti');
    if(start==='recipes')await expect(description).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp('#nutrition-'+slug+'$'));
   }
   expect(await page.locator('#app-content').evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
   await page.goBack();
   await expect(current).toHaveText(links[links.length-2][0]);
   await page.goForward();
   await expect(current).toHaveText(links[links.length-1][0]);
   if(info.project.name==='chromium' && width!==320)
    await nav.screenshot({path:info.outputPath(group+'-'+width+'.png')});
  }
 }
 await page.goto('/#nutrition-prep');
 await expect(page.getByRole('navigation',{name:'Odjeljci · Recepti'}).locator('[aria-current="page"]')).toHaveText('Moji recepti');
});

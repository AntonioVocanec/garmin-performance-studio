import {test, expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

test('partial recipe fiber survives portions, dates and trend grouping', async ({page,request})=>{
  const create=async(path:string,data:object)=>{
    const response=await request.post('/api/nutrition'+path,{data,headers:{'Idempotency-Key':crypto.randomUUID()}});
    expect(response.ok(),await response.text()).toBe(true);
    return (await response.json()).data;
  };
  const ingredients=[];
  for(const [i,fiber] of [8,3,2,null].entries()){
    const food=await create('/foods',{name:'Sastojak '+(i+1),source:'Test',nutrients:{kcal:100,fiber}});
    ingredients.push({foodId:food.id,quantity:'100'});
  }
  const recipe=await create('/recipes',{name:'Zobena kaša s voćem',ingredients,portions:'1',steps:['Pomiješaj sastojke.']});
  expect(recipe.nutritionPerPortion.fiberInfo).toMatchObject({knownSum:'13',partial:true,covered:3,total:4});
  for(const [date,quantity] of [['2023-12-31','1'],['2024-01-01','0.5']]){
    await create('/diary/entries',{date,meal:'breakfast',kind:'recipe',sourceId:recipe.versionId,quantity,consumeInventory:false});
  }
  await mockDashboardApi(page);
  await page.goto('/#nutrition-overview');
  const tile=page.locator('.nutrition-day-summary .macro.fiber');
  const date=page.locator('#date');
  await date.fill('2023-12-31');
  // Finish date editing before scrolling. WebKit commits a focused date on pointerdown.
  await date.blur();
  await date.dispatchEvent('change');
  await expect(tile.locator('strong')).toHaveText(/^13( \/ \d+)? g$/);
  await tile.getByRole('button').click();
  await expect(tile.getByRole('button')).toHaveAttribute('aria-expanded','true');
  const panel=page.locator('#fiber-details');
  await expect(panel).toContainText('Sastojak 4 · Nedostaje podatak o vlaknima');
  await expect(panel).toContainText('3 od 4 sastojaka');
  await expect(panel).toContainText('Najmanje 13 g');
  for(const width of [320,360,390,1366]){
    await page.setViewportSize({width,height:844});
    await tile.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
    await expect(panel).toBeVisible();
    expect(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
    expect(await tile.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
    await page.screenshot({path:'tmp/fiber/day-'+width+'.png'});
  }
  await date.fill('2024-01-01');
  await date.dispatchEvent('change');
  await expect(tile.locator('strong')).toHaveText(/^7( \/ \d+)? g$/);
  await expect(panel).toContainText('Najmanje 6,5 g');
  const breakfast=page.locator('section.nutrition-meal').filter({hasText:'Zobena kaša s voćem'});
  await expect(breakfast.locator('.macros')).toContainText('7 g vlakana');
  await breakfast.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
  await breakfast.getByRole('button',{name:/Radnje obroka/}).click();
  await breakfast.getByText('Sažetak obroka',{exact:true}).click();
  await expect(page.getByRole('dialog')).toContainText('7 g vlakana');
  await page.keyboard.press('Escape');
  await page.goto('/#nutrition-trends');
  await date.fill('2024-01-01');
  await date.dispatchEvent('change');
  const metric=page.getByRole('button',{name:/^Vlakna/});
  await metric.click();
  await expect(metric).toContainText('≥ 9,7 g');
  const chart=page.locator('#nutrition-macro-chart');
  await expect(chart).toHaveAttribute('aria-label',/Najmanje 6,5 g/);
  for(const [period,heading] of [['3 mjeseca','Tjedni prosjeci'],['1 godina','Mjesečni prosjeci']]){
    await page.getByRole('button',{name:period,exact:true}).click();
    await expect(chart).toHaveAttribute('aria-label',new RegExp(heading+'.*Najmanje 13 g.*Najmanje 6,5 g'));
  }
});

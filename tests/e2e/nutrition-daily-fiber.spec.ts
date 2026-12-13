import {test,expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

test('daily fiber, progress, meal, summary and entry share the serving-adjusted USDA amount', async({page})=>{
  await mockDashboardApi(page);
  const info={knownSum:'9.584466',partial:true,estimated:false,covered:1,total:2,withReferences:'13.784466'};
  const nutrients={kcal:'500',protein:'27',carbs:'62',fat:'14',fiber:null};
  await page.route('**/api/nutrition/diary?**',route=>{
    const date=new URL(route.request().url()).searchParams.get('date');
    const unknown=date==='2024-06-02';
    const fiberInfo=unknown?{knownSum:null,partial:false,estimated:false,total:1,covered:0}:info;
    const entries=[{id:'one',meal:'lunch',name:'Salata s lećom',quantity:'1.5',unit:'portion',
      nutrients:{...nutrients,sourceKind:'recipe'},fiberInfo:{...fiberInfo,missing:[{
        name:'Salata',reason:'Nedostaje podatak o vlaknima',
        reference:unknown?undefined:{fdcId:169248,grams:'350',per100g:'1.2',fiber:'4.2'},
      }]}}];
    return route.fulfill({json:{ok:true,data:{date,complete:false,entries,nutrients,targets:{fiber:'30'},
      fiberInfo,mealFiber:{lunch:fiberInfo}}}});
  });
  await page.goto('/#nutrition-overview');
  const tile=page.locator('.nutrition-day-summary .macro.fiber');
  const lunch=page.getByRole('region',{name:'Ručak',exact:true});
  const details=page.locator('#fiber-details');
  await expect(tile.locator('strong')).toHaveText('≈ 13,8 / 30 g');
  await expect(tile.getByRole('progressbar')).toHaveAttribute('value','13.784466');
  await expect(tile).toContainText(/≈ 46 % cilja ·\s*16 g do cilja/);
  await tile.getByRole('button').click();
  await expect(details).toContainText('Ručak · ≈ 13,8 g');
  await expect(details).toContainText('Salata s lećom · ≈ 13,8 g');
  await expect(details).toContainText('USDA 169248 · ≈ 4,2 g');
  await expect(details).not.toContainText('Nedostaje');
  await expect(lunch.locator('.macros')).toContainText('≈ 13,8 g vlakana');
  for(const width of [320,390,862]){
    await page.setViewportSize({width,height:844});
    for(const element of [tile,details,lunch.locator('.macros')]){
      await expect(element).toBeVisible();
      expect(await element.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
    }
    await details.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
    await page.screenshot({path:'tmp/fiber/daily-usda-'+width+'.png'});
  }
  await lunch.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
  await lunch.getByRole('button',{name:/Radnje obroka/}).click();
  await lunch.getByText('Sažetak obroka',{exact:true}).click();
  await expect(page.getByRole('dialog')).toContainText('≈ 13,8 g vlakana');
  await page.getByRole('dialog').getByRole('button',{name:'Zatvori'}).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(lunch.getByRole('button',{name:/Radnje obroka/})).toBeFocused();
  const expand=lunch.getByRole('button',{name:'Ručak',exact:true});
  if(await expand.getAttribute('aria-expanded')==='false')await expand.click();
  const entry=lunch.getByRole('button',{name:/Detalji unosa/});
  await entry.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
  await entry.click();
  await expect(page.getByRole('region',{name:'Zabilježene nutritivne vrijednosti'})).toContainText('≈ 13,8 g');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.locator('#date').fill('2024-06-02');
  await page.locator('#date').dispatchEvent('change');
  await expect(tile.locator('strong')).toHaveText('— / 30 g');
  await expect(tile.getByRole('progressbar')).toHaveCount(0);
  await expect(lunch.locator('.macros')).toContainText('— g vlakana');
});

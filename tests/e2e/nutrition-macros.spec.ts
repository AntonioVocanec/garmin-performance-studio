import {test, expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';
import {dailyEnergy,nutrientSummary} from '../../frontend/src/lib/nutritionTrends';
import {summarize,diaryCarbs,byMeal,type DiaryDay} from '../../frontend/src/lib/trendComparison';
import {portion,readMeal,preview} from '../../frontend/src/lib/mealSwap';
import {macroRows} from '../../frontend/src/lib/energyBalance';
import type {Diary,Recipe} from '../../frontend/src/lib/nutritionApi';

test('a different date or an unknown label cannot change previously calculated carbs',()=>{
  const nutrients={kcal:'300',carbs:'70',fiber:'10',protein:'8',fat:'0'};
  const days:DiaryDay[]=['2026-03-16','2026-03-17'].map((date,i)=>{
    const macroInfo={carbs:{value:i?'70':'60',estimated:!i,reported:!!i}};
    return {date,complete:true,nutrients,targets:{carbs:'65'},macroInfo,
      comparableNutrients:{...nutrients,carbs:i?null:'60'},
      items:[{meal:'lunch',name:'Test',nutrients,macroInfo,euCarbs:i?null:'60',estimated:false,missingFiber:[]}]};
  });
  const points=dailyEnergy(days,[],null);
  const summary=summarize(days,points,'carbs','2026-03-18',diaryCarbs(days));
  expect(summary.rows.map(r=>r.value)).toEqual([60,70]);
  expect(summary.rows.map(r=>r.gap)).toEqual([-5,5]);
  expect(byMeal(summary.rows)[0].value).toBe(130);
  expect(nutrientSummary(days,'carbs',true).value).toBe(65);
  expect(nutrientSummary(days.slice(0,1),'carbs').value).toBe(60);
  const meal=readMeal(days[0],'lunch',points[0]);
  const recipe=portion({id:'r',perPortion:nutrients,nutritionPerPortion:{partial:{},macroInfo:days[0].macroInfo}} as unknown as Recipe);
  expect(preview(meal,recipe,1)?.carbs).toMatchObject({after:60,delta:0,estimated:true});
  days[0].macroInfo!.carbs!.partial=true;
  expect(readMeal(days[0],'lunch',points[0])?.nutrients.carbs).toBeNull();
  expect(summarize(days,points,'carbs','2026-03-18',true).rows[0].gap).toBeNull();
  expect(macroRows({...days[0],entries:[]} as Diary).find(m=>m.key==='carbs')).toMatchObject({grams:60,partial:true});
});

test('one mixed recipe agrees across its portion, diary, meal, entry, date and trend chart',async({page,request})=>{
  const date='2022-05-22';
  const create=async(path:string,data:object)=>{
    const r=await request.post('/api/nutrition'+path,{data,headers:{'Idempotency-Key':crypto.randomUUID()}});
    expect(r.ok(),await r.text()).toBe(true);
    return (await r.json()).data;
  };
  const ingredients=[];
  for(const [carbDefinition,carbs,fiber] of [['total_including_fiber',70,10],['eu_available',15,5],['unknown',5,2]]){
    const food=await create('/foods',{name:'Macro '+carbDefinition,source:'Test',
      nutrients:{kcal:300,protein:4,fat:0,carbs,fiber},nutritionData:{carbDefinition}});
    ingredients.push({foodId:food.id,quantity:'100'});
  }
  const recipe=await create('/recipes',{name:'Miješana porcija',ingredients,portions:'2',steps:['Test']});
  expect(recipe.nutritionPerPortion.macroInfo.carbs).toMatchObject({value:'40',estimated:true,reported:true});
  await create('/diary/entries',{date,meal:'lunch',kind:'recipe',sourceId:recipe.versionId,quantity:'1.5',consumeInventory:false});
  const get=async(path:string)=>(await (await request.get('/api/nutrition/'+path)).json()).data;
  const diary=await get('diary?date='+date);
  const [trend]=await get('analytics?summary=true&trendDetails=true&start='+date+'&end='+date);
  expect(diary.macroInfo).toEqual(trend.macroInfo);
  expect(diary.macroInfo).toEqual(diary.mealMacros.lunch);
  expect(diary.macroInfo).toEqual(diary.entries[0].macroInfo);
  const plannedDate='2022-05-23';
  await create('/plan/entries',{date:plannedDate,meal:'lunch',recipeVersionId:recipe.versionId,portions:'1'});
  const planned=await get('diary?date='+plannedDate);
  expect(planned.macroInfo.carbs.value).toBe('40');
  expect(planned.recorded.macroInfo).toEqual({});
  expect(diary.nutrients.carbs).toBe('67.5');
  expect(diary.comparableNutrients.carbs).toBeNull();
  expect(diary.macroInfo).toMatchObject({carbs:{value:'60'},fat:{value:'0'},protein:{value:'9'}});
  await mockDashboardApi(page);
  await page.goto('/#nutrition-overview');
  await page.locator('#date').fill(plannedDate);
  await page.locator('#date').dispatchEvent('change');
  await expect(page.locator('.nutrition-day-summary')).toContainText('Bez planiranih porcija.');
  for(const key of ['protein','carbs','fat'])
    await expect(page.locator('.nutrition-day-summary .macro.'+key+' strong')).toHaveText(/^—( \/ \d+)? g$/);
  await page.locator('#date').fill(date);
  await page.locator('#date').dispatchEvent('change');
  const meal=page.getByRole('region',{name:'Ručak',exact:true});
  const tile=page.locator('.nutrition-day-summary .macro.carbs');
  await expect(tile.locator('strong')).toHaveText(/^60( \/ \d+)? g$/);
  for(const label of ['9 g proteina','60 g ugljikohidrata','0 g masti'])await expect(meal.locator('.macros')).toContainText(label);
  for(const width of [320,390,862]){
    await page.setViewportSize({width,height:844});
    for(const element of [tile,meal]){
      await element.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
      expect(await element.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
    }
    await page.screenshot({path:'tmp/macros/meal-usda-'+width+'.png'});
  }
  await meal.getByRole('button',{name:/Detalji unosa/}).click();
  await expect(page.getByRole('region',{name:'Zabilježene nutritivne vrijednosti'})).toContainText('≈ 60 g');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.locator('.quick-nav [href="#nutrition-trends"]').click();
  await page.locator('.composition').getByRole('button',{name:/^Svi dani/}).click();
  await page.locator('.composition').getByRole('button',{name:/^Ugljikohidrati/}).first().click();
  await expect(page.locator('.composition .day .meter').last()).toContainText('60 g');
  await expect(page.locator('#nutrition-macro-chart')).toHaveAttribute('aria-label',/60 g/);
});

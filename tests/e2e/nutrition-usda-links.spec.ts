import {test, expect} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

test('catalogue links a generic ingredient without replacing the label or a branded product', async({page,request})=>{
  await mockDashboardApi(page);
  const nutrients={kcal:112, protein:22.5, fat:2, carbs:0};
  const description='Chicken, breast, boneless, skinless, raw';
  const create=async(dataType:string)=>{
    const name='QA '+dataType+' '+crypto.randomUUID();
    const res=await request.post('/api/nutrition/foods?allowDuplicate=true',{headers:{'Idempotency-Key':crypto.randomUUID()},
      data:{name,source:'USDA FoodData Central · /100 g',sourceId:'2646170',nutrients,
        micronutrients:{'Vitamin B12':{value:0,unit:'ug'}},
        nutritionData:{usda:{description,dataType,nutrients,carbDefinition:'unknown',energyMethod:'usda_1008'},
          originalValues:[{nutrientId:'1008',name:'Energy',unit:'kcal',value:112}]}}});
    expect(res.ok(),await res.text()).toBeTruthy();
    return (await res.json()).data;
  };
  const food=await create('Foundation'),brand=await create('Branded');
  expect(brand.usdaReference).toBeUndefined();
  expect(food.usdaReference.fdcId).toBe(171077);
  expect(food.micronutrients).toEqual({'Vitamin B12':{value:'0',unit:'ug'}});
  await page.goto('/#nutrition-catalog');
  const search=page.getByRole('searchbox',{name:'Pretraži katalog'});
  await search.fill(food.name);
  const row=page.locator('.catalog-row').filter({hasText:food.name});
  await row.locator('.identity').click();
  await row.getByText('USDA dopuna · 15 procjena').click();
  await expect(row.locator('.linked')).toContainText('Selen');
  await expect(row.locator('.linked')).toContainText('22,8 µg');
  await expect(row.locator('.linked')).not.toContainText('Vitamin B12');
  await expect(row.getByRole('link',{name:/Dopuna/})).toHaveAttribute('href',/\/171077\/nutrients$/);
  for(const width of [320,390,1366]){
    await page.setViewportSize({width,height:844});
    expect(await row.evaluate(e=>e.scrollWidth-e.clientWidth)).toBeLessThanOrEqual(1);
  }
  await page.getByText('Kvaliteta nutritivnih podataka',{exact:true}).click();
  const linked=page.getByRole('group',{name:'Kvaliteta u cijelom katalogu'}).getByRole('button',{name:/S dopunama/});
  await linked.click();
  await search.fill(brand.name);
  await expect(page.locator('.catalog-row')).toHaveCount(0);
  await linked.click();
  await search.fill(brand.name);
  await page.locator('.catalog-row .identity').click();
  await expect(page.getByText(/USDA dopuna/)).toHaveCount(0);
});
test('historical USDA contributions are labelled in the meal and never treated as a second dose', async({page})=>{
  await mockDashboardApi(page);
  const reading={name:'Selen',group:'minerals',value:'11.4',unit:'ug',partial:false,estimated:true,usdaRefs:[171077]};
  await page.route('**/api/nutrition/diary?*',route=>{
    const date=new URL(route.request().url()).searchParams.get('date');
    const entries=[{id:'archived',name:'Piletina',meal:'lunch',quantity:'50',unit:'g',
      nutrients:{micronutrients:[]},micronutrients:[reading]}];
    return route.fulfill({json:{ok:true,data:{date,complete:true,entries,targets:{},nutrients:{},micronutrients:[{...reading,sources:{food:'11.4',supplements:null,supplementUnknown:false,products:[]}}]}}});
  });
  await page.goto('/#nutrition-overview');
  await page.locator('#date').fill('2026-11-09');
  await page.locator('#date').dispatchEvent('change');
  await page.getByRole('tab',{name:'Vitamini i minerali'}).click();
  const panel=page.getByRole('article',{name:'Vitamini i minerali'});
  const row=panel.locator('summary').filter({hasText:'Selen'});
  await expect(row).toContainText('11,4 µg');
  await row.press('Enter');
  const source=panel.getByRole('group',{name:'Izvori · Selen'});
  await expect(source.getByText(/Zbroj uključuje USDA procjene/)).toBeVisible();
  await expect(source.getByText('Najveći poznati doprinos hrane')).toBeVisible();
  await expect(source.locator('.reading-sources')).not.toContainText('Dodaci —');
  await expect(source.locator('.contribution')).toContainText('11,4 µg · procjena');
  await expect(source.getByRole('link',{name:/USDA · 171077/})).toHaveAttribute('href',/\/171077\/nutrients$/);
  for(const width of [320,390,862]){
    await page.setViewportSize({width,height:844});
    expect(await source.evaluate(e=>e.scrollWidth-e.clientWidth)).toBeLessThanOrEqual(1);
  }
});

test('audited US total carbohydrates retain the label and distinguish zero, missing and ml',async({page,request})=>{
  await mockDashboardApi(page);
  await page.setViewportSize({width:320,height:740});
  for(const [id,description,carbs,fiber] of [
    ['2020713','OATS',67.5,10], ['2600036','ARBORIO RICE, ARBORIO',77.78,0],
    ['2021609','SUGAR',100,null], ['2102008','WHOLE MILK',5,0],
  ] as const){
    const nutrients={carbs,fiber};
    const name='Audit '+crypto.randomUUID();
    const res=await request.post('/api/nutrition/foods?allowDuplicate=true',{headers:{'Idempotency-Key':crypto.randomUUID()},
      data:{name,source:'USDA FoodData Central · /100 g',sourceId:id,nutrients,
        nutritionData:{usda:{description,dataType:'Branded',nutrients,carbDefinition:'unknown',energyMethod:'unknown'},
        originalValues:[{nutrientId:'1005',unit:'g',name:'Carbohydrate, by difference',value:carbs},
          {nutrientId:'1079',unit:'g',name:'Fiber, total dietary',value:fiber}]}}});
    expect(res.ok(),await res.text()).toBeTruthy();
    const food=(await res.json()).data;
    expect(Number(food.nutrients.carbs)).toBe(carbs);
    await page.goto('/#nutrition-catalog');
    if(id!=='2020713')await page.reload();
    await page.getByRole('searchbox',{name:'Pretraži katalog'}).fill(name);
    const card=page.locator('.catalog-row').filter({hasText:name});
    await card.locator('.identity').click();
    await expect(card.locator('.carb-proof')).toContainText('Ukupni UH uključuju vlakna');
    await expect(card.locator('.coverage')).not.toContainText('nije potvrđena');
    if(fiber===null||id==='2102008'){
      expect(food.comparableNutrients.carbs).toBeNull();
      await expect(card.locator('.coverage')).toContainText(fiber===null?'Vlakna nisu navedena':'masu porcije');
    }else{
      expect(Number(food.comparableNutrients.carbs)).toBeCloseTo(carbs-fiber);
      await expect(card.locator('.carb-proof')).toContainText(id==='2020713'?'57,5 g':'77,78 g');
    }
    expect(await card.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
  }
});

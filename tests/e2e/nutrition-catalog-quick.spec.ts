import {expect, test} from '@playwright/test';
import {mockDashboardApi,openNewDiaryFood} from './fixtures';

test('catalog searches a large local collection and opens only the selected declaration',async({page},info)=>{
  await mockDashboardApi(page);
  const foods=Array.from({length:94},(_,i)=>({
    id:String(i),name:'Namirnica '+i,source:'Deklaracija',unit:'g',state:'label',version:1,
    nutrients:{kcal:'105',fat:'0',carbs:'15',protein:'8',fiber:null},minimumQuantity:'0',
    allergens:[],dietaryTags:[],allergensKnown:false,gramsPerUnit:null,
  }));
  foods[0].name='Grčki jogurt';
  foods[1].name='Maslac';
  foods[2].name='Zobene pahuljice';
  foods[3].name='Mlijeko';
  foods[4].name='Banana, raw';
  foods[5].name='Šumsko voće';
  foods[6].name='Mlijeko 1%';
  foods[7].name='Mlijeko 1,5%';
  foods[8].name='Mlijeko 10%';
  foods[9].name='Mlijeko 0,1%';
  Object.assign(foods[10],{name:'Zobeni napitak',nutritionData:{openFoodFacts:{name:'Zobeni napitak',brand:'100% Farma',code:'1234567890123'}}});
  Object.assign(foods[0],{nutritionData:{openFoodFacts:{brand:'Mljekara',code:'8881230456789'}}});
  foods[90].name='Lješnjaci i čokolada '+ 'proizvod'.repeat(12);
  Object.assign(foods[90],{nutritionData:{usda:{description:'Organic hazelnuts'}}});
  await page.route('**/api/nutrition/inventory',route=>route.fulfill({json:{ok:true,data:[]}}));
  let reads=0;
  await page.route('**/api/nutrition/foods',route=>{
    reads++;
    return route.fulfill({json:{ok:true,data:foods}});
  });
  await page.setViewportSize({width:390,height:844});
  await page.goto('/#nutrition-catalog');
  const search=page.getByRole('searchbox',{name:'Pretraži katalog'});
  const rows=page.locator('.catalog-row');
  await expect(search).toBeVisible();
  await expect(rows).toHaveCount(94);
  await expect(page.getByRole('button',{name:'Uredi deklaraciju'})).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Spremi novu verziju'})).toHaveCount(0);
  if(info.project.name==='chromium')await page.screenshot({path:info.outputPath('catalog-390.png')});
  for(const term of ['GRCKI','jogurt grcki','mljekara','1230456']){
    await search.fill(term);
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText('Grčki jogurt');
  }
  for(const width of [1366,390]){
    await page.setViewportSize({width,height:844});
    for(const term of ['100% Farma','Farma','Zobeni napitak','1234567890123']){
      await search.fill(term);
      await expect(rows).toHaveCount(1);
      await expect(rows).toContainText('Zobeni napitak');
    }
    for(const name of ['Mlijeko 1%','Mlijeko 1,5%','Mlijeko 10%']){
      await search.fill(name.toLocaleLowerCase('hr'));
      await expect(rows).toHaveCount(1);
      await expect(rows).toContainText(name);
    }
  }
  await search.fill('mlijeko 9%');
  await expect(rows).toHaveCount(0);
  await search.fill('mlijeko');
  await expect(rows).toHaveCount(5);
  await search.fill('nema rezultata xyz');
  await expect(page.getByText('Nema rezultata za tu pretragu.')).toBeVisible();
  await page.getByRole('button',{name:'Očisti pretragu'}).click();
  await expect(search).toBeFocused();
  await expect(rows).toHaveCount(94);
  await search.fill('rolled oats');
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText('Zobene pahuljice');
  await search.fill('sumsko');
  await page.getByRole('button',{name:'Detalji namirnice · Šumsko voće'}).press('Enter');
  await expect(rows).toContainText('0 g');
  await expect(rows).toContainText('Vlakna—');
  await expect(page.getByRole('button',{name:'Uredi deklaraciju'})).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  if(info.project.name==='chromium')await page.screenshot({path:info.outputPath('catalog-open-390.png')});
  await search.fill('hazelnuts');
  await expect(rows).toHaveCount(1);
  await expect(page.getByRole('button',{name:'Uredi deklaraciju'})).toHaveCount(0);
  await rows.getByRole('button',{name:/Detalji namirnice/}).click();
  for(const width of [320,390,862,1366]){
    await page.setViewportSize({width,height:900});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
    await rows.getByRole('button',{name:/Radnje namirnice/}).click();
  await page.getByRole('dialog',{name:'Radnje namirnice'}).getByRole('button',{name:'Dopuni',exact:true}).click();
    const receipt=page.getByRole('dialog',{name:'Prijem namirnica'});
    await expect(receipt).toContainText(foods[90].name);
    await expect(receipt.getByLabel('Količina za prijem · g')).toBeFocused();
    expect(await receipt.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
    await page.keyboard.press('Escape');
    await expect(receipt).toBeHidden();
  }
  expect(reads).toBe(1);
});

test('catalog replenishment and explicit edit change the selected food only, keeping the query',async({page,request},info)=>{
  await mockDashboardApi(page);
  await page.setViewportSize({width:390,height:844});
  const prefix='Katalog '+crypto.randomUUID().slice(0,8);
  const create=async(suffix:string)=>{
    const response=await request.post('/api/nutrition/foods',{data:{
      name:prefix+suffix,unit:'ml',gramsPerUnit:'1.03',minimumQuantity:'150.5',
      source:'Test deklaracije',nutrients:{kcal:'54',protein:'3.2'},
    },headers:{'Idempotency-Key':crypto.randomUUID()}});
    expect(response.ok(),await response.text()).toBe(true);
    return (await response.json()).data;
  };
  const first=await create(' A'),second=await create(' B');
  await page.goto('/#nutrition-catalog');
  const search=page.getByRole('searchbox',{name:'Pretraži katalog'});
  await search.fill(prefix);
  const row=page.locator('.catalog-row').filter({hasText:second.name});
  await page.getByRole('button',{name:/Ispod minimuma/}).click();
  await row.getByRole('button',{name:/Radnje namirnice/}).click();
  await page.getByRole('dialog',{name:'Radnje namirnice'}).getByRole('button',{name:'Dopuni',exact:true}).click();
  const receipt=page.getByRole('dialog',{name:'Prijem namirnica'});
  await expect(receipt.getByRole('combobox',{name:'Namirnica',exact:true})).toHaveCount(0);
  await expect(receipt).toContainText(second.name);
  await receipt.getByLabel('Količina za prijem · ml').fill('250,5');
  await receipt.getByLabel('Lokacija').selectOption('fridge');
  await receipt.getByRole('button',{name:'Potvrdi prijem'}).click();
  await expect(receipt).toBeHidden();
  await expect(row).toHaveCount(0);
  await expect(page.getByText(/Zaprimljeno 250,5 ml/)).toBeVisible();
  await page.getByRole('button',{name:/Na zalihi/}).click();
  await expect(row.locator('.balance')).toHaveText('Na zalihi 250,5 ml');
  await expect(row).toContainText('Zaprimljeno 250,5 ml');
  await page.locator('.filters button').first().click();
  await expect(search).toHaveValue(prefix);
  const inventory=(await (await request.get('/api/nutrition/inventory')).json()).data;
  expect(inventory.filter((lot:{food_id:string})=>[first.id,second.id].includes(lot.food_id)))
    .toMatchObject([{food_id:second.id,quantity:'250.5',location:'fridge'}]);
  await row.getByRole('button',{name:/Detalji namirnice/}).click();
  const edit=row.getByRole('button',{name:'Uredi deklaraciju'});
  await edit.click();
  const dialog=page.getByRole('dialog',{name:'Uredi deklaraciju'});
  await expect(dialog.getByLabel('Naziv',{exact:true})).toHaveValue(second.name);
  await expect(dialog.getByText(/Postavke zaliha|Prag niske zalihe|Inventarna jedinica|Grama po ml|Prijemu namirnica/)).toHaveCount(0);
  await dialog.getByLabel('Energija · kcal na 100 g').fill('73');
  await page.keyboard.press('Escape');
  await expect(edit).toBeFocused();
  await edit.click();
  await expect(dialog.getByLabel('Energija · kcal na 100 g')).toHaveValue('54');
  await dialog.getByLabel('Energija · kcal na 100 g').fill('62');
  await dialog.getByRole('button',{name:'Spremi novu verziju'}).click();
  await expect(dialog).toBeHidden();
  await expect(row).toContainText('62 kcal');
  await expect(row).toContainText('Deklaracija je spremljena.');
  await expect(search).toHaveValue(prefix);
  await expect(page.locator('.catalog-row').filter({hasText:first.name})).toContainText('54 kcal');
  const foods=(await (await request.get('/api/nutrition/foods')).json()).data;
  expect(foods.find((f:{id:string})=>f.id===second.id)).toMatchObject({
    unit:'ml',gramsPerUnit:'1.03',minimumQuantity:'150.5',version:2,nutrients:{kcal:'62'},
  });
  const after=(await (await request.get('/api/nutrition/inventory')).json()).data;
  const forFood=(lot:{food_id:string})=>lot.food_id===second.id;
  expect(after.filter(forFood)).toEqual(inventory.filter(forFood));
  if(info.project.name==='chromium')await page.screenshot({path:info.outputPath('catalog-edited.png')});
});

test('catalog separates the first receipt settings from nutrition edits on mobile and desktop',async({page,request},info)=>{
  await mockDashboardApi(page);
  const name='Mlijeko '+crypto.randomUUID().slice(0,8);
  const response=await request.post('/api/nutrition/foods',{data:{
    name,unit:'ml',source:'Deklaracija',minimumQuantity:'400',nutritionData:{basis:'100ml',energyMethod:'declared'},
    nutrients:{kcal:'54',protein:'3.2',fat:'1.5',carbs:'4.9',fiber:'0',sugars:'4.9',saturatedFat:'1'},
    micronutrients:{Kalcij:{value:'120',unit:'mg'}},allergens:['mlijeko'],allergensKnown:true,
  },headers:{'Idempotency-Key':crypto.randomUUID()}});
  expect(response.ok(),await response.text()).toBe(true);
  const saved=(await response.json()).data;
  await page.goto('/#nutrition-overview');
  const create=await openNewDiaryFood(page);
  await expect(create.getByLabel('Inventarna jedinica')).toBeVisible();
  await create.getByText('Postavke zaliha · opcionalno').click();
  await expect(create.getByLabel(/Prag niske zalihe/)).toBeVisible();
  await create.getByRole('button',{name:'Zatvori',exact:true}).click();
  await page.locator('.quick-nav [href="#nutrition-catalog"]').click();
  await page.getByRole('searchbox',{name:'Pretraži katalog'}).fill(name);
  await page.getByRole('button',{name:'Detalji namirnice · '+name}).click();
  await page.getByRole('button',{name:'Uredi deklaraciju'}).click();
  const dialog=page.getByRole('dialog',{name:'Uredi deklaraciju'});
  await expect(dialog.getByText(/zalihe|zaliha|Inventarna jedinica/i)).toHaveCount(0);
  await expect(dialog.locator('details[open]')).toHaveCount(0);
  await expect(dialog.getByLabel('Vlakna · g na 100 ml')).toHaveValue('0');
  await expect(dialog.getByLabel('Dodani šećeri · g na 100 ml')).toHaveValue('');
  await expect(dialog.getByLabel('Proteini · g na 100 ml')).toHaveValue('3.2');
  const fits=async()=>expect(await dialog.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
  for(const width of [862,390,320]){
    await page.setViewportSize({width,height:width===862?1060:844});
    await fits();
    if(info.project.name==='chromium')await page.screenshot({path:info.outputPath('declaration-'+width+'.png')});
  }
  await dialog.locator('summary').filter({hasText:'Mikronutrijenti'}).click();
  await expect(dialog.getByLabel('Naziv mikronutrijenta')).toHaveValue('Kalcij');
  await dialog.getByLabel('Vrijednost',{exact:true}).fill('125');
  await dialog.getByText('Alergeni i oznake').click();
  await expect(dialog.getByLabel('Sastav i alergeni provjereni na izvoru')).toBeChecked();
  await dialog.getByText('Izvor i način izračuna').click();
  await expect(dialog.getByLabel('Izvor podataka')).toHaveValue('Deklaracija');
  await fits();
  await dialog.getByLabel('Proteini · g na 100 ml').fill('3,5');
  await dialog.getByRole('button',{name:'Spremi novu verziju'}).click();
  await expect(dialog).toBeHidden();
  const foods=(await (await request.get('/api/nutrition/foods')).json()).data;
  expect(foods.find((food:{id:string})=>food.id===saved.id)).toMatchObject({
    unit:'ml',minimumQuantity:'400',nutritionData:{basis:'100ml'},allergensKnown:true,allergens:['mlijeko'],
    nutrients:{protein:'3.5',fiber:'0',addedSugars:null},micronutrients:{Kalcij:{value:'125',unit:'mg'}},
  });
});

test('editing a USDA item keeps source metadata and the piece conversion',async({page,request},info)=>{
  await mockDashboardApi(page);
  const sourceId=String(Math.floor(100000000+Math.random()*800000000));
  const nutrients={kcal:'52',fat:'0.65',carbs:'14.29',protein:'0',fiber:'3.2',sugars:'10.39',saturatedFat:'0'};
  const response=await request.post('/api/nutrition/foods',{data:{
    name:'Jabuka '+sourceId,unit:'piece',gramsPerUnit:'185',minimumQuantity:'5',
    source:'USDA FoodData Central · /100 g',sourceId,nutrients,
    nutritionData:{usda:{description:'APPLE',dataType:'Branded',nutrients,carbDefinition:'unknown',energyMethod:'usda_1008'},
      carbDefinition:'unknown',energyMethod:'usda_1008',originalValues:[{nutrientId:'1008',unit:'kcal',value:'52'}]},
  },headers:{'Idempotency-Key':crypto.randomUUID()}});
  expect(response.ok(),await response.text()).toBe(true);
  const saved=(await response.json()).data;
  await page.setViewportSize({width:862,height:1261});
  await page.goto('/#nutrition-catalog');
  await page.getByRole('searchbox',{name:'Pretraži katalog'}).fill(sourceId);
  await page.getByRole('button',{name:'Detalji namirnice · Jabuka '+sourceId,exact:true}).click();
  await page.getByRole('button',{name:'Uredi deklaraciju'}).click();
  const dialog=page.getByRole('dialog',{name:'Uredi deklaraciju'});
  const basis=dialog.getByLabel('Prikaz i unos deklaracije');
  await expect(basis).toHaveValue('piece');
  await expect(dialog.getByLabel('Energija · kcal po komadu')).toHaveValue('96.2');
  await basis.selectOption('100g');
  await expect(dialog.getByLabel('Energija · kcal na 100 g')).toHaveValue('52');
  await expect(dialog.getByLabel(/zaliha|Inventarna jedinica|Grama po komadu/i)).toHaveCount(0);
  await expect(dialog.getByText(/USDA FoodData/)).not.toBeVisible();
  for(const width of [862,390]){
    await page.setViewportSize({width,height:width===862?1261:844});
    const save=dialog.getByRole('button',{name:'Spremi novu verziju'});
    if(width===390)await save.scrollIntoViewIfNeeded();
    await expect(save).toBeInViewport();
    await expect(save).toBeEnabled();
    expect(await dialog.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
    if(info.project.name==='chromium')await dialog.screenshot({path:info.outputPath('jabuka-'+width+'.png')});
  }
  await dialog.getByText('Izvor i način izračuna').click();
  await expect(dialog.getByText(/USDA FoodData/)).toContainText('FDC '+sourceId);
  await dialog.getByLabel('Vlakna · g na 100 g').fill('3,4');
  await dialog.getByRole('button',{name:'Spremi novu verziju'}).click();
  await expect(dialog).toBeHidden();
  const foods=(await (await request.get('/api/nutrition/foods')).json()).data;
  expect(foods.find((f:{id:string})=>f.id===saved.id)).toMatchObject({
    sourceId,unit:'piece',gramsPerUnit:'185',minimumQuantity:'5',nutrients:{fiber:'3.4',protein:'0'},
    nutritionData:{preferredQuantityUnit:'g',usda:{description:'APPLE',nutrients:{fiber:'3.2'}},energyMethod:'usda_1008'},
  });
});

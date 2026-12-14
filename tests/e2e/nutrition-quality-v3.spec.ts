import {expect,test} from '@playwright/test';
import {mockDashboardApi} from './fixtures';
import {canCheckUsda,duplicateIndex,foodQuality,missingFields,relations} from '../../frontend/src/lib/foodQuality';
import type {Food,UsdaDraft} from '../../frontend/src/lib/nutritionApi';

function sample(){
  const nutrients={kcal:'54',protein:'0',carbs:'4.8',sugars:'5.06',fat:'3',fiber:null};
  const methods={carbDefinition:'total_including_fiber',energyMethod:'usda_1008'};
  return {name:'QA mlijeko '+crypto.randomUUID().slice(0,6),source:'USDA FoodData Central · /100 g',
    sourceId:String(Math.floor(Math.random()*1e8)+700000000),state:'label',unit:'g',nutrients,
    micronutrients:{Kalcij:{value:'0',unit:'mg'}},nutritionData:{...methods,basis:'100g',
      usda:{...methods,description:'QA food',dataType:'Foundation',nutrients}}};
}
function preview(f:ReturnType<typeof sample>){
  const nutrients={...f.nutrients,protein:'9',fiber:'0'};
  return {...f,nutrients,nutritionData:{...f.nutritionData,usda:{...f.nutritionData.usda,nutrients}},
    microAliases:{'calcium, ca':'Kalcij','iron, fe':'Željezo','kalcij':'Kalcij'},
    micronutrients:{'Calcium, Ca':{value:'100',unit:'mg'},'Iron, Fe':{value:'0.3',unit:'mg'}}} as UsdaDraft;
}
test('source mismatches, possible rounding and definition boundaries',()=>{
  const f=sample() as unknown as Food;
  expect(foodQuality(f)).toMatchObject({sourceMismatch:true,mismatch:true,rounding:false});
  expect(relations({sugars:'99.8',carbs:'99.6'})[0].rounding).toBe(false);
  expect(relations({addedSugars:'1.8',sugars:'1.75'})[0].rounding).toBe(true);
  expect(relations({sugars:'2',carbs:null,fiber:'3'})).toHaveLength(0);
  expect(relations({fiber:'5',carbs:'0'},'eu_available')).toHaveLength(0);
  expect(relations({fiber:'5',carbs:'0'},'total_including_fiber')).toHaveLength(1);
  expect(relations({saturatedFat:'3',fat:'0'})).toHaveLength(1);
});
test('possible duplicates use identity and exclude the current item',()=>{
  const f={...sample(),id:'a',name:'Šećer'} as unknown as Food;
  const find=duplicateIndex([f]);
  expect(find(f,'a')).toEqual([]);
  expect(find({...f,name:'renamed'})[0].reason).toContain('FDC');
  expect(find({...f,sourceId:null,name:'secer'})).toHaveLength(1);
  expect(find({...f,sourceId:null,state:'cooked'})).toHaveLength(0);
  expect(find({...f,sourceId:null,nutritionData:{basis:'100ml'}})).toHaveLength(0);
});
test('same FDC only, respects zeros, manual edits and equivalent micronutrient names',()=>{
  const item=sample(), f=item as unknown as Food, draft=preview(item);
  const proposed=()=>missingFields(f,draft,f.nutrients,[],item.nutritionData.carbDefinition);
  expect(proposed()).toEqual({macros:{fiber:'0'},micros:{Željezo:{value:'0.3',unit:'mg'}}});
  expect(missingFields(f,draft,{...f.nutrients,fiber:'3'},['Iron, Fe'],item.nutritionData.carbDefinition)).toEqual({macros:{},micros:{}});
  expect(canCheckUsda({...f,barcodeLinked:true})).toBe(false);
  item.nutritionData.usda.dataType='Branded';
  expect(proposed).toThrow();
  item.nutritionData.usda.dataType='Foundation';
  draft.nutritionData.basis='100ml';
  expect(proposed).toThrow();
  draft.nutritionData.basis='100g';
  draft.sourceId='7';
  expect(proposed).toThrow();
});
test('mobile quality review and explicit fill followed by ordinary versioned save',async({page,request})=>{
  await mockDashboardApi(page);
  const item=sample();
  const response=await request.post('/api/nutrition/foods',{data:item,headers:{'Idempotency-Key':crypto.randomUUID()}});
  expect(response.ok(),await response.text()).toBeTruthy();
  const old=(await response.json()).data;
  const read=async()=>((await (await request.get('/api/nutrition/foods')).json()).data as Food[]).find(x=>x.id===old.id)!;
  let checks=0;
  await page.route('**/api/nutrition/food-imports/**/preview?quality=true',route=>{
    checks++;
    return route.fulfill({json:{ok:true,data:preview(item)}});
  });
  await page.setViewportSize({width:320,height:740});
  await page.goto('/#nutrition-catalog');
  await page.locator('.quality > summary').click();
  await page.getByRole('button',{name:/^Nesklad iznosa/}).click();
  await page.getByRole('searchbox',{name:'Pretraži katalog'}).fill(item.name);
  const card=page.locator('.catalog-row').filter({hasText:item.name});
  await card.locator('.identity').click();
  await expect(card).toContainText('Isti nesklad postoji');
  await expect(card).toContainText('5,06 g');
  await page.locator('.quality > summary').scrollIntoViewIfNeeded();
  await page.locator('.quality').screenshot({path:test.info().outputPath('quality.png')});
  await card.getByRole('button',{name:'Uredi deklaraciju'}).click();
  const dialog=page.getByRole('dialog',{name:'Uredi deklaraciju'});
  await expect(dialog.getByText('Provjeri dopune u USDA')).toBeVisible();
  expect(checks).toBe(0);
  await dialog.getByText('Provjeri dopune u USDA').click();
  const panel=dialog.getByRole('region',{name:'Dopuna iz USDA'});
  await expect(panel).toContainText('Željezo');
  await expect(panel).not.toContainText('Kalcij');
  for(const width of [320,390,862]){
    await page.setViewportSize({width,height:844});
    expect(await dialog.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
    if(width===390)await dialog.screenshot({path:test.info().outputPath('offer.png')});
  }
  await panel.getByText('Primijeni dopune u obrascu').click();
  expect((await read()).version).toBe(old.version);
  await dialog.getByRole('button',{name:'Spremi novu verziju'}).click();
  await expect(dialog).toBeHidden();
  const updated=await read();
  expect(checks).toBe(1);
  expect(updated.version).toBe(old.version+1);
  expect(updated.nutrients).toEqual({...old.nutrients,fiber:'0'});
  expect(updated.micronutrients).toEqual({...old.micronutrients,Željezo:{value:'0.3',unit:'mg'}});
  expect(updated.nutritionData?.usda).toEqual(old.nutritionData.usda);
});

test('editing warns on another food with same name and leaves the draft intact on lookup failure',async({page,request})=>{
  await mockDashboardApi(page);
  const item=sample(), other=sample();
  for(const entry of [item,other]){
    const response=await request.post('/api/nutrition/foods',{data:entry,headers:{'Idempotency-Key':crypto.randomUUID()}});
    expect(response.ok(),await response.text()).toBeTruthy();
  }
  await page.route('**/api/nutrition/food-imports/**/preview?quality=true',r=>r.fulfill({status:503,json:{ok:false,error:'offline'}}));
  await page.goto('/#nutrition-catalog');
  await page.getByRole('searchbox',{name:'Pretraži katalog'}).fill(item.name);
  const card=page.locator('.catalog-row').filter({hasText:item.name});
  await card.locator('.identity').click();
  await card.getByRole('button',{name:'Uredi deklaraciju'}).click();
  const dialog=page.getByRole('dialog',{name:'Uredi deklaraciju'});
  const name=dialog.getByRole('textbox',{name:'Naziv',exact:true});
  await name.fill(other.name);
  await expect(dialog).toContainText('Isti naziv, stanje i osnovica');
  await expect(dialog.getByText('Provjeri dopune u USDA')).toHaveCount(0);
  await name.fill(item.name);
  await expect(dialog).not.toContainText('Isti naziv, stanje i osnovica');
  const fiber=dialog.getByLabel('Vlakna · g na 100 g',{exact:true});
  await fiber.fill('1');
  await dialog.getByText('Provjeri dopune u USDA').click();
  await expect(dialog.getByRole('alert')).toContainText('USDA trenutačno nije dostupan');
  await expect(fiber).toHaveValue('1');
});

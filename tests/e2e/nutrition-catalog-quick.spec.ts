import {expect, test} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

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
  Object.assign(foods[0],{nutritionData:{openFoodFacts:{brand:'Mljekara',code:'8881230456789'}}});
  foods[90].name='Lješnjaci i čokolada '+ 'proizvod'.repeat(12);
  Object.assign(foods[90],{nutritionData:{usda:{description:'Organic hazelnuts'}}});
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
    await rows.getByRole('button',{name:/Dopuni zalihu/}).click();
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
      name:prefix+suffix,unit:'ml',source:'Test deklaracije',nutrients:{kcal:'54',protein:'3.2'},
    },headers:{'Idempotency-Key':crypto.randomUUID()}});
    expect(response.ok(),await response.text()).toBe(true);
    return (await response.json()).data;
  };
  const first=await create(' A'),second=await create(' B');
  await page.goto('/#nutrition-catalog');
  const search=page.getByRole('searchbox',{name:'Pretraži katalog'});
  await search.fill(prefix);
  const row=page.locator('.catalog-row').filter({hasText:second.name});
  await row.getByRole('button',{name:/Dopuni zalihu/}).click();
  const receipt=page.getByRole('dialog',{name:'Prijem namirnica'});
  await expect(receipt.getByRole('combobox',{name:'Namirnica',exact:true})).toHaveCount(0);
  await expect(receipt).toContainText(second.name);
  await receipt.getByLabel('Količina za prijem · ml').fill('250,5');
  await receipt.getByLabel('Lokacija').selectOption('fridge');
  await receipt.getByRole('button',{name:'Potvrdi prijem'}).click();
  await expect(receipt).toBeHidden();
  await expect(row).toContainText('Zaprimljeno 250,5 ml');
  await expect(search).toHaveValue(prefix);
  const inventory=(await (await request.get('/api/nutrition/inventory')).json()).data;
  expect(inventory.filter((lot:{food_id:string})=>[first.id,second.id].includes(lot.food_id)))
    .toMatchObject([{food_id:second.id,quantity:'250.5',location:'fridge'}]);
  await row.getByRole('button',{name:/Detalji namirnice/}).click();
  const edit=row.getByRole('button',{name:'Uredi deklaraciju'});
  await edit.click();
  const dialog=page.getByRole('dialog',{name:'Uredi deklaraciju'});
  await expect(dialog.getByLabel('Naziv',{exact:true})).toHaveValue(second.name);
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
  if(info.project.name==='chromium')await page.screenshot({path:info.outputPath('catalog-edited.png')});
});

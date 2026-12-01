import { expect, test, type Page } from '@playwright/test';
import { mockDashboardApi } from './fixtures';

async function openPhoto(page:Page,byKeyboard=false){
  await mockDashboardApi(page);
  await page.route('**/api/nutrition/energy?**',route=>route.fulfill({json:{ok:true,data:{status:'unavailable'}}}));
  await page.goto('/#nutrition-overview');
  await page.getByRole('button',{name:'Dodaj unos · Ručak'}).click();
  const photoTrigger=page.getByRole('button',{name:'Fotografiraj obrok',exact:true});
  if(byKeyboard)await photoTrigger.press('Enter');
  else await photoTrigger.click();
  return page.getByRole('dialog',{name:'Fotografiraj obrok'});
}

test('opens photo import with keyboard focus and offers a shorter catalogue query',async ({page,request})=>{
  const name='Šumsko voće';
  const description='miješano bobičasto voće (maline, kupine, borovnice)';
  const descriptiveName='zrelo šumsko voće (ubrano ujutro)';
  const unmatched='Neprepoznat zalogajvxyz';
  const created=await request.post('/api/nutrition/foods',{data:{name,source:'Testna deklaracija',nutrients:{kcal:45}}});
  expect(created.ok()).toBe(true);
  await page.route('**/api/nutrition/ai/photo',route=>route.fulfill({json:{ok:true,data:{
    items:[{name:description,grams:80,kcal:50},{name:descriptiveName,grams:20,kcal:null},
      {name:unmatched,grams:null,kcal:null}],question:null,
  }}}));
  await page.setViewportSize({width:320,height:844});
  const photo=await openPhoto(page,true);
  await expect(photo.getByLabel('Odaberi fotografiju')).toBeFocused();
  await photo.getByRole('button',{name:'Natrag na ručni unos'}).press('Enter');
  const opener=page.getByRole('button',{name:'Fotografiraj obrok',exact:true});
  await expect(opener).toBeFocused();
  await opener.press('Enter');
  await expect(photo.getByLabel('Odaberi fotografiju')).toBeFocused();
  await selectTestPhoto(page);
  await photo.getByRole('checkbox',{name:/Potvrđujem slanje/}).check();
  await photo.getByRole('button',{name:'Analiziraj fotografiju'}).click();
  const row=photo.getByRole('group',{name:description,exact:true});
  const search=row.getByRole('searchbox',{name:'Pronađi namirnicu'});
  await expect(search).toHaveValue(description);
  const shorter=row.getByRole('button',{name:'Pretraži kraći upit: šumsko voće'});
  await expect(shorter).toBeVisible();
  await expect(row.getByRole('button',{name:/Šumsko voće.*45 kcal/})).toHaveCount(0);
  await expect(photo.getByRole('button',{name:'Spremi obrok'})).toBeDisabled();
  await shorter.press('Enter');
  await expect(search).toHaveValue('šumsko voće');
  await expect(search).toBeFocused();
  await row.getByRole('button',{name:/Šumsko voće.*45 kcal/}).click();
  await expect(photo.getByRole('group',{name,exact:true}).getByLabel('Količina · g')).toHaveValue('80');
  const descriptiveRow=photo.getByRole('group',{name:descriptiveName,exact:true});
  await expect(descriptiveRow.getByRole('button',{name:'Pretraži kraći upit: šumsko voće'})).toBeVisible();
  const unknown=photo.getByRole('group',{name:unmatched,exact:true});
  await expect(unknown.getByText('Pokušaj s kraćim nazivom.')).toBeVisible();
  await expect(unknown.getByRole('button',{name:/Pretraži kraći upit/})).toHaveCount(0);
});

async function selectTestPhoto(page:Page){
  const encoded=await page.evaluate(()=>{
    const canvas=document.createElement('canvas');
    canvas.width=64;
    canvas.height=64;
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await page.getByLabel('Odaberi fotografiju').setInputFiles({
    name:'lokalna-fotografija.png',mimeType:'image/png',buffer:Buffer.from(encoded,'base64'),
  });
}

test('reviews a photo on mobile and saves confirmed food and an estimate together',async ({page,request})=>{
  const name='Zobene '+crypto.randomUUID();
  const foodResponse=await request.post('/api/nutrition/foods',{data:{name,source:'Test',nutrients:{kcal:400}}});
  expect(foodResponse.ok()).toBe(true);
  const food=(await foodResponse.json()).data;
  for(const [state,kcal] of [['cooked',70],['dry',390]] as const){
    const declaration=await request.post('/api/nutrition/foods',{
      data:{name:name+' prilog',state,source:'Testna deklaracija',nutrients:{kcal}},
    });
    expect(declaration.ok()).toBe(true);
  }
  for(const [suffix,details] of [
    ['bez energije',{unit:'ml',nutritionData:{basis:'100ml'},nutrients:{kcal:0}}],
    ['bez podatka',{nutrients:{kcal:null}}],
  ] as const){
    const declaration=await request.post('/api/nutrition/foods',{
      data:{...details,name:name+' '+suffix,source:'Testna deklaracija'},
    });
    expect(declaration.ok()).toBe(true);
  }
  let calls=0;
  await page.route('**/api/nutrition/ai/photo',route=>{
    calls++;
    expect(route.request().headers()['x-photo-consent']).toBe('1');
    expect(route.request().headers()['content-type']).toBe('image/jpeg');
    expect(route.request().postDataBuffer()?.subarray(0,2)).toEqual(Buffer.from([0xff,0xd8]));
    return route.fulfill({json:{ok:true,data:{items:[
      {name,grams:100,kcal:350},{name:'Umiješano jelo',grams:150,kcal:210},
    ],question:'Je li dodano ulje?'}}});
  });
  await page.setViewportSize({width:390,height:844});
  const photo=await openPhoto(page);
  const day=await page.locator('#date').inputValue();
  await request.post('/api/nutrition/inventory/receipts',{
    data:{foodId:food.id,quantity:'80',location:'pantry',receivedOn:day},headers:{'Idempotency-Key':crypto.randomUUID()},
  });
  await selectTestPhoto(page);
  const analyze=photo.getByRole('button',{name:'Analiziraj fotografiju'});
  await expect(analyze).toBeDisabled();
  expect(calls).toBe(0);
  await photo.getByRole('checkbox',{name:/Potvrđujem slanje/}).check();
  await analyze.click();
  await expect(photo.getByText(/Je li dodano ulje/)).toBeVisible();
  await expect(photo.getByRole('img')).toHaveCount(0);
  const catalog=photo.getByRole('group',{name,exact:true});
  await expect(catalog.getByLabel('Količina · g')).toHaveValue('100');
  await catalog.getByRole('button',{name:'Promijeni namirnicu'}).click();
  await expect(catalog.getByRole('button',{name:/kuhano.*70 kcal.*100 g/})).toBeVisible();
  await expect(catalog.getByRole('button',{name:/suho.*390 kcal.*100 g/})).toBeVisible();
  await expect(catalog.getByRole('button',{name:/bez energije.*0 kcal.*100 ml/})).toBeVisible();
  await expect(catalog.getByRole('button',{name:/bez podatka.*energija nepoznata/})).toBeVisible();
  await catalog.getByRole('list').getByText(name,{exact:true}).click();
  await expect(catalog.getByLabel('Količina · g')).toHaveValue('100');
  await catalog.getByRole('checkbox',{name:'Skini s raspoložive zalihe'}).check();
  const estimate=photo.getByRole('group',{name:'Umiješano jelo'});
  await estimate.getByRole('button',{name:'Zabilježi kao procjenu'}).click();
  const amount=estimate.getByLabel('Količina · g',{exact:true});
  const energy=estimate.getByLabel(/Procjena energije/);
  await expect(energy).toHaveValue('210');
  await amount.fill('');
  await expect(energy).toHaveValue('');
  await amount.fill('75,5');
  await expect(energy).toHaveValue('105.7');
  await energy.fill('90');
  await amount.fill('151');
  await expect(energy).toHaveValue('180');
  await energy.fill('0');
  await amount.fill('75,5');
  await expect(energy).toHaveValue('0');
  await energy.fill('90');
  await photo.getByRole('button',{name:'Spremi obrok'}).click();
  await expect(photo.getByRole('alert')).toContainText('nedostaje 20 g');
  const read=async ()=>(await (await request.get('/api/nutrition/diary?date='+day)).json()).data.entries;
  expect((await read()).some((entry:{name:string})=>entry.name===name)).toBe(false);
  await photo.getByRole('button',{name:'Spremi unatoč manjku'}).click();
  await expect(photo).toBeHidden();
  await expect(page.getByText('Procjena sa slike',{exact:true}).first()).toBeVisible();
  expect(await read()).toEqual(expect.arrayContaining([
    expect.objectContaining({name,nutrients:expect.objectContaining({kcal:'400',photoEstimate:true})}),
    expect.objectContaining({name:'Umiješano jelo',quantity:'75.5',nutrients:expect.objectContaining({kcal:'90',protein:null,photoEstimate:true})}),
  ]));
  expect(calls).toBe(1);
});

test('ignores a delayed draft after returning to manual logging',async ({page})=>{
  let release!:()=>void;
  const response=new Promise<void>(resolve=>{release=resolve});
  await page.route('**/api/nutrition/ai/photo',async route=>{
    await response;
    await route.fulfill({json:{ok:true,data:{items:[{name:'Zakašnjela juha',grams:120,kcal:null}],question:null}}});
  });
  const photo=await openPhoto(page);
  await selectTestPhoto(page);
  await photo.getByRole('checkbox',{name:/Potvrđujem slanje/}).check();
  const requested=page.waitForRequest('**/api/nutrition/ai/photo');
  await photo.getByRole('button',{name:'Analiziraj fotografiju'}).click();
  await requested;
  await photo.getByRole('button',{name:'Natrag na ručni unos'}).click();
  release();
  const manual=page.getByRole('dialog',{name:'Dodaj obrok'});
  await expect(manual.getByRole('searchbox',{name:'Pretraži namirnice'})).toBeVisible();
  await manual.getByRole('button',{name:'Fotografiraj obrok'}).click();
  await expect(photo.getByText('Zakašnjela juha')).toHaveCount(0);
  await expect(photo.getByLabel('Odaberi fotografiju')).toBeVisible();
});

test('an unreadable image offers manual entry and a fresh call requires new consent',async ({page})=>{
  const keys:string[]=[];
  await page.route('**/api/nutrition/ai/photo', route=>{
    keys.push(route.request().headers()['idempotency-key']);
    return route.fulfill({status:422,json:{ok:false,error:'Na slici nije prepoznat obrok.'}});
  });
  const photo=await openPhoto(page);
  await selectTestPhoto(page);
  const consent=photo.getByRole('checkbox',{name:/Potvrđujem slanje/});
  await consent.check();
  await photo.getByRole('button',{name:'Analiziraj fotografiju'}).click();
  await expect(photo.getByRole('alert')).toContainText('nije prepoznat obrok');
  await photo.getByRole('button',{name:'Ponovno dohvati rezultat'}).click();
  await expect(photo.getByRole('alert')).toContainText('nije prepoznat obrok');
  expect(keys[0]).toBe(keys[1]);
  await photo.getByRole('button',{name:'Pripremi novi AI poziv'}).click();
  await expect(consent).not.toBeChecked();
  await expect(photo.getByRole('button',{name:'Analiziraj fotografiju'})).toBeDisabled();
  await photo.getByRole('button',{name:'Natrag na ručni unos'}).click();
  await expect(page.getByRole('dialog',{name:'Dodaj obrok'})).toBeVisible();
});

test('previews two declared foods from a photo before confirming the meal', async ({page,request})=>{
  const foods=[
    {name:'Zobene pahuljice',label:'Ovsene pahuljice',grams:100,kcal:80,magnesium:40},
    {name:'Borovnice',label:'Borovnice',grams:50,kcal:60,magnesium:10},
  ];
  for(const food of foods){
    const response=await request.post('/api/nutrition/foods',{data:{name:food.name,source:'Testna deklaracija',
      nutrients:{kcal:food.kcal},micronutrients:{'Magnesium, Mg':{value:food.magnesium,unit:'mg'}}}});
    expect(response.ok(),await response.text()).toBe(true);
  }
  await page.route('**/api/nutrition/ai/photo',route=>route.fulfill({json:{ok:true,data:{
    items:foods.map(food=>({name:food.label,grams:food.grams,kcal:99})),question:null,
  }}}));
  await page.setViewportSize({width:390,height:844});
  const photo=await openPhoto(page);
  const day=await page.locator('#date').inputValue();
  const diary=async()=>(await (await request.get('/api/nutrition/diary?date='+day)).json()).data;
  await selectTestPhoto(page);
  await photo.getByRole('checkbox',{name:/Potvrđujem slanje/}).check();
  await photo.getByRole('button',{name:'Analiziraj fotografiju'}).click();
  await expect(photo.getByText('Ukupna energija obroka · 110 kcal')).toBeVisible();
  expect((await diary()).entries.filter((entry:{name:string})=>foods.some(food=>food.name===entry.name))).toEqual([]);
  const blueberries=photo.getByRole('group',{name:'Borovnice',exact:true});
  await blueberries.getByLabel('Količina · g').fill('75');
  await expect(photo.getByText('Ukupna energija obroka · 125 kcal')).toBeVisible();
  await blueberries.getByText('Vitamini i minerali',{exact:true}).click();
  await expect(blueberries.getByText('Magnezij · 7,5 mg',{exact:true})).toBeVisible();
  await photo.getByRole('button',{name:'Spremi obrok',exact:true}).click();
  await expect(photo).toBeHidden();
  const saved=(await diary()).entries;
  expect(saved).toEqual(expect.arrayContaining([
    expect.objectContaining({name:'Zobene pahuljice',quantity:'100',nutrients:expect.objectContaining({kcal:'80'})}),
    expect.objectContaining({name:'Borovnice',quantity:'75',nutrients:expect.objectContaining({kcal:'45'}),
      micronutrients:expect.arrayContaining([expect.objectContaining({name:'Magnezij',value:'7.5'})])}),
  ]));
});

test('saves editable estimated macros and minerals for food outside the catalogue', async ({page,request})=>{
  const name='Kraftna čokolada '+crypto.randomUUID().slice(0,8);
  await page.route('**/api/nutrition/ai/photo',route=>route.fulfill({json:{ok:true,data:{question:null,items:[
    {name,grams:70,kcal:290,protein:4,carbs:32,fat:16,fiber:0,
     micronutrients:[{name:'Magnezij',unit:'mg',value:60}]},
  ]}}}));
  const photo=await openPhoto(page);
  const day=await page.locator('#date').inputValue();
  await selectTestPhoto(page);
  await photo.getByRole('checkbox',{name:/Potvrđujem slanje/}).check();
  await photo.getByRole('button',{name:'Analiziraj fotografiju'}).click();
  await photo.getByRole('button',{name:'Zabilježi kao procjenu'}).click();
  await photo.getByLabel('Količina · g').fill('35');
  await expect(photo.getByLabel('Ugljikohidrati · g')).toHaveValue('16');
  await expect(photo.getByLabel('Vlakna · g')).toHaveValue('0');
  await photo.getByText('Procijenjeni vitamini i minerali',{exact:true}).click();
  await expect(photo.getByLabel('Magnezij · mg')).toHaveValue('30');
  await photo.getByLabel('Proteini · g').clear();
  await photo.getByRole('button',{name:'Spremi obrok',exact:true}).click();
  await expect(photo).toBeHidden();
  const diary=(await (await request.get('/api/nutrition/diary?date='+day)).json()).data;
  expect(diary.entries.find((entry:{name:string})=>entry.name===name)).toMatchObject({
    quantity:'35',nutrients:{kcal:'145',protein:null,carbs:'16',fat:'8',fiber:'0',sourceKind:'estimate'},
    micronutrients:[expect.objectContaining({name:'Magnezij',value:'30',estimated:true})],
  });
  await page.getByRole('tab',{name:'Vitamini i minerali'}).click();
  const magnesium=page.locator('summary').filter({has:page.getByText('Magnezij',{exact:true})});
  await expect(magnesium).toContainText('procjena');
});

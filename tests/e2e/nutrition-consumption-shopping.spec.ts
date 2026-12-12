import {expect, test} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

test('shopping from consumption includes selected items and stocks only the confirmed receipt', async ({page,request})=>{
  const date='2016-04-16';
  const suffix=crypto.randomUUID().slice(0,8);
  const post=(path:string,data?:object,key=crypto.randomUUID())=>request.post('/api/nutrition/'+path,{
    data,headers:{'Idempotency-Key':key},
  });
  async function save(path:string,data:object){
    const r=await post(path,data);
    expect(r.ok(),await r.text()).toBe(true);
    return (await r.json()).data;
  }
  async function stockAndEat(name:string){
    const food=await save('foods',{name:name+' '+suffix,source:'Testna deklaracija',nutrients:{kcal:100}});
    await save('inventory/receipts',{foodId:food.id,quantity:'100',location:'pantry',receivedOn:date});
    const entry=await save('diary/entries',{date,meal:'lunch',kind:'food',sourceId:food.id,quantity:'20.125'});
    return {food,entry};
  }
  const oats=await stockAndEat('Zob za kupovinu');
  const rice=await stockAndEat('Riža za provjeru');
  const listData={end:date,items:[{foodId:rice.food.id,quantity:'20.125'}]};
  const available=async(foodId:string)=>{
    const lots=(await (await request.get('/api/nutrition/inventory')).json()).data as {food_id:string;quantity:string}[];
    return lots.filter(lot=>lot.food_id===foodId).map(lot=>lot.quantity);
  };

  await mockDashboardApi(page);
  await page.setViewportSize({width:390,height:844});
  await page.goto('/#nutrition-consumption');
  await page.locator('#date').fill(date);
  await page.locator('#date').press('Tab');
  const report=page.getByRole('region',{name:'Potrošnja u 30 dana'});
  const build=report.getByRole('button',{name:'Izradi popis za kupovinu'});
  await expect(build).toBeDisabled();
  await report.getByRole('checkbox',{name:rice.food.name}).check();
  const duplicate=await post('shopping/lists/from-consumption',{...listData,items:[...listData.items,...listData.items]});
  expect(duplicate.status()).toBe(422);
  await post('operations/'+rice.entry.operationId+'/reverse');
  await build.click();
  await expect(page.locator('.nutrition [role=alert]')).toContainText('Potrošnja se promijenila');
  await expect(page.getByRole('button',{name:'Osvježi prehranu'})).toHaveCount(0);
  await page.locator('#refresh').click();
  await expect(report.getByRole('checkbox',{name:rice.food.name})).toHaveCount(0);
  await report.getByRole('checkbox',{name:oats.food.name}).check();
  await build.click();
  await expect(page.getByRole('button',{name:'Popisi za kupovinu'})).toHaveAttribute('aria-expanded','true');
  await expect(page).toHaveURL(/#nutrition-consumption$/);

  const lists=async()=>(await (await request.get('/api/nutrition/shopping/lists')).json()).data;
  const saved=(await lists()).find((list:{name:string})=>list.name==='Kupovina prema potrošnji · 16.04.2016.');
  expect(saved.items).toEqual([expect.objectContaining({food_id:oats.food.id,quantity:'20.125'})]);
  expect(await available(oats.food.id)).toEqual(['79.875']);
  const list=page.getByRole('heading',{name:saved.name,exact:true}).locator('..');
  await expect(list.getByRole('heading')).toBeFocused();
  await expect(build).toBeDisabled();
  await report.getByRole('checkbox',{name:oats.food.name}).check();
  const item=list.locator('details.nutrition-notice');
  await item.locator(':scope > summary').click();
  await item.getByLabel('Potrebna količina').fill('30,5');
  await item.getByLabel('Kupljeno (još ne mijenja inventar)').check();
  await item.getByRole('button',{name:'Spremi stavku'}).click();
  await expect(item.locator(':scope > summary')).toContainText('30,5 g · kupljeno');
  expect(await available(oats.food.id)).toEqual(['79.875']);

  await item.getByText('Zaprimi kupljeno u inventar',{exact:true}).click();
  await item.getByLabel('Stvarno primljena količina · g').fill('32');
  await item.getByRole('button',{name:'Potvrdi prijem u inventar'}).click();
  await expect(item.locator(':scope > summary')).toContainText('zaprimljeno');
  expect(await available(oats.food.id)).toEqual(['79.875','32']);
  expect(await available(rice.food.id)).toEqual(['100']);
  await expect(report.getByRole('checkbox',{name:oats.food.name})).toBeChecked();
  await expect(build).toBeEnabled();

  const key=crypto.randomUUID();
  const payload={end:date,items:[{foodId:oats.food.id,quantity:'20.125'}]};
  const first=await post('shopping/lists/from-consumption',payload,key);
  const repeat=await post('shopping/lists/from-consumption',payload,key);
  expect(first.ok()).toBe(true);
  expect(await first.json()).toEqual(await repeat.json());

  await page.getByRole('button',{name:'Novi prazan popis'}).click();
  await expect(page.getByRole('heading',{name:'Popis za kupovinu',exact:true}).first()).toBeFocused();
  expect((await lists())[0].items).toEqual([]);
});

test('shopping opens inside consumption and retries a failed list read without repeating creation',async({page},info)=>{
  await mockDashboardApi(page);
  await page.clock.setFixedTime(new Date('2026-12-12T12:00:00Z'));
  let saves=0, reads=0, catalogue=0;
  await page.route('**/api/nutrition/inventory/consumption?**',route=>{
    const end=new URL(route.request().url()).searchParams.get('end');
    return route.fulfill({json:{ok:true,data:{start:'2026-11-13',end,items:[
      {foodId:'milk',name:'Mlijeko',quantity:'750',unit:'ml',lastUsed:end},
      {foodId:'apple',name:'Jabuke',quantity:'5',unit:'piece',lastUsed:end},
    ]}}});
  });
  await page.route('**/api/nutrition/foods',route=>{
    catalogue++;
    return route.fulfill({json:{ok:true,data:[{id:'milk',name:'Mlijeko',unit:'ml'}]}});
  });
  await page.route('**/api/nutrition/shopping/lists/from-consumption',route=>{
    saves++;
    return route.fulfill({json:{ok:true,data:{id:'saved'}}});
  });
  await page.route('**/api/nutrition/shopping/lists',route=>{
    if(++reads===1)return route.fulfill({status:503,json:{detail:'Pokušaj ponovno'}});
    return route.fulfill({json:{ok:true,data:[{id:'saved',name:'Kupovina prema potrošnji',items:[
      {id:'item',name:'Mlijeko',unit:'ml',quantity:'750',version:1,received:false,checked:false},
    ]}]}});
  });
  await page.setViewportSize({width:390,height:844});
  await page.goto('/#nutrition-consumption');
  const report=page.getByRole('region',{name:'Potrošnja u 30 dana'});
  const toggle=page.getByRole('button',{name:'Popisi za kupovinu'});
  await expect(toggle).toHaveAttribute('aria-expanded','false');
  await report.getByRole('checkbox',{name:'Mlijeko'}).check();
  expect(reads).toBe(0);
  if(info.project.name==='chromium')await page.screenshot({path:info.outputPath('potrosnja-390.png')});
  const build=report.getByRole('button',{name:'Izradi popis za kupovinu'});
  await build.click();
  const alert=page.locator('#shopping-content [role=alert]');
  await expect(alert).toContainText('Popis je spremljen.');
  await expect(alert).toBeFocused();
  await expect(build).toBeDisabled();
  await alert.getByRole('button',{name:'Pokušaj ponovno'}).click();
  await expect(page.getByRole('heading',{name:'Kupovina prema potrošnji'})).toBeFocused();
  await expect(report).toBeVisible();
  expect(saves).toBe(1);
  expect(reads).toBe(2);
  expect(catalogue).toBe(0);
  await page.evaluate(()=>window.scrollTo(0,0));
  if(info.project.name==='chromium')await page.screenshot({path:info.outputPath('popisi-390.png')});
  await page.getByText('Ručno dodaj namirnicu',{exact:true}).click();
  await expect(page.getByRole('combobox',{name:'Namirnica'})).toBeVisible();
  expect(catalogue).toBe(1);
  for(const width of [320,390,862]){
    await page.setViewportSize({width,height:844});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  }
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded','false');
  await expect(report).toBeVisible();
});

test('a report failure leaves manual shopping available on the old link and an empty day',async({page})=>{
  await mockDashboardApi(page);
  let attempts=0;
  await page.route('**/api/nutrition/inventory/consumption?**',route=>{
    if(!attempts++)return route.fulfill({status:503,json:{detail:'Izvještaj je nedostupan.'}});
    const end=new URL(route.request().url()).searchParams.get('end');
    return route.fulfill({json:{ok:true,data:{start:end,end,items:[]}}});
  });
  let created=false;
  await page.route('**/api/nutrition/shopping/lists/empty',route=>{
    created=true;
    return route.fulfill({json:{ok:true,data:{id:'manual'}}});
  });
  await page.route('**/api/nutrition/shopping/lists',route=>route.fulfill({json:{
    ok:true,data:created?[{id:'manual',name:'Ručni popis',items:[]}]:[],
  }}));
  await page.goto('/#nutrition-shopping');
  await expect(page.getByRole('link',{name:'Potrošnja',exact:true})).toHaveAttribute('aria-current','location');
  await expect(page.getByText('Nema spremljenih popisa za kupovinu.')).toBeVisible();
  await page.getByRole('button',{name:'Novi prazan popis'}).click();
  const manual=page.getByRole('heading',{name:'Ručni popis'});
  await expect(manual).toBeFocused();
  await page.getByRole('button',{name:'Ponovno učitaj potrošnju'}).click();
  await expect(page.getByText('U ovom razdoblju nema evidentirane potrošnje zaliha.')).toBeVisible();
  await expect(manual).toBeVisible();
  await expect(page.getByRole('button',{name:'Izračunaj manjkove'})).toBeEnabled();
});

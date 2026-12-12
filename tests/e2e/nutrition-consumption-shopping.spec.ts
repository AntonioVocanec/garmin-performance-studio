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
  await report.getByRole('link',{name:'Otvori kupovinu'}).click();

  const lists=async()=>(await (await request.get('/api/nutrition/shopping/lists')).json()).data;
  const saved=(await lists()).find((list:{name:string})=>list.name==='Kupovina prema potrošnji · 16.04.2016.');
  expect(saved.items).toEqual([expect.objectContaining({food_id:oats.food.id,quantity:'20.125'})]);
  expect(await available(oats.food.id)).toEqual(['79.875']);
  const list=page.getByRole('heading',{name:saved.name,exact:true}).locator('..');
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

  const key=crypto.randomUUID();
  const payload={end:date,items:[{foodId:oats.food.id,quantity:'20.125'}]};
  const first=await post('shopping/lists/from-consumption',payload,key);
  const repeat=await post('shopping/lists/from-consumption',payload,key);
  expect(first.ok()).toBe(true);
  expect(await first.json()).toEqual(await repeat.json());

  await page.getByRole('button',{name:'Novi prazan popis'}).click();
  await expect(page.getByRole('heading',{name:'Popis za kupovinu',exact:true})).toBeVisible();
  expect((await lists())[0].items).toEqual([]);
});

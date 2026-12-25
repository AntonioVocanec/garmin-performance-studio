import {isolatedTest} from './isolated-api';
import {expect, test, type APIRequestContext} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

test.use({serviceWorkers:'block',viewport:{width:390,height:844}});

async function post(request:APIRequestContext,path:string,data:object){
  const res=await request.post('/api/nutrition/'+path,{data,headers:{'Idempotency-Key':crypto.randomUUID()}});
  expect(res.ok()).toBe(true);
  return (await res.json()).data;
}

test('supplement catalog supports search, tracking, refills and declarations in one place',async({page,request},info)=>{
  await mockDashboardApi(page);
  const name='Čisti cink QA';
  const product=await post(request,'supplements/catalogue',{
    declaration:{name,brand:'Primjer',unit:'capsule',servingSize:2,basis:'serving',
      ingredients:[{name:'Cink',amount:'20',unit:'mg'},{name:'Bakar',amount:'2',unit:'mg'}]},
    tracking:false,quantity:0,
  });
  const supplements=page.locator('.nutrition-subnav [href="#nutrition-catalog-supplements"]');
  const catalog=page.locator('.nutrition-subnav [href="#nutrition-catalog"]');
  const card=page.locator('.bottles > li').filter({hasText:name});
  await page.goto('/#nutrition-inventory');
  await expect(catalog).toHaveAttribute('aria-current','page');
  await supplements.click();
  await card.getByRole('button',{name:/Detalji dodatka/}).click();
  await expect(card).toContainText('Zaliha se ne prati');
  await expect(card).toContainText('10 mg po jedinici');
  await card.getByRole('button',{name:/Detalji dodatka/}).click();
  await expect(supplements).toHaveAttribute('aria-current','page');
  await expect(page.locator('.quick-nav [aria-current=location]')).toHaveText('Zalihe');
  const search=page.getByRole('searchbox',{name:'Pretraži dodatke prehrani'});
  await search.fill('nepostojeci proizvod');
  await expect(page.getByText('Nema dodataka za tu pretragu.')).toBeVisible();
  await search.fill('primjer cisti bakar');
  await expect(card).toHaveCount(1);
  const save=async(title:string,quantity:string)=>{
    const dialog=page.getByRole('dialog',{name:title});
    await dialog.getByRole('textbox').fill(quantity);
    await dialog.getByRole('button',{name:'Spremi stanje'}).click();
    await expect(dialog).toBeHidden();
  };
  await card.getByRole('button',{name:/Radnje dodatka/}).click();
  await page.getByRole('dialog',{name:'Radnje dodatka'}).getByRole('button',{name:'Dopuni',exact:true}).click();
  await save('Prati zalihu','5');
  await expect(card.locator('.balance')).toHaveText('5 kaps.');
  const refill=card.getByRole('button',{name:/Radnje dodatka/});
  await refill.click();
  await page.getByRole('dialog',{name:'Radnje dodatka'}).getByRole('button',{name:'Dopuni',exact:true}).click();
  const amount=page.getByRole('dialog',{name:'Dodaj na zalihu'});
  await amount.getByRole('textbox').fill('0');
  await amount.getByRole('button',{name:'Spremi stanje'}).click();
  await expect(amount.getByRole('alert')).toContainText('veću od nule');
  await save('Dodaj na zalihu','7');
  await expect(card.locator('.balance')).toHaveText('12 kaps.');
  await expect(search).toHaveValue('primjer cisti bakar');
  for(const width of [320,390,862,1366]){
    await page.setViewportSize({width,height:844});
    await expect(refill).toBeVisible();
    expect(await page.locator('#app-content').evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(2);
    expect(await card.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(2);
    if(info.project.name==='chromium' && width===390)await page.screenshot({path:info.outputPath('supplements-390.png')});
  }
  await card.getByRole('button',{name:/Detalji dodatka/}).click();
  await card.getByRole('button',{name:'Ažuriraj deklaraciju'}).click();
  const dialog=page.getByRole('dialog',{name:'Ažuriraj deklaraciju'});
  await expect(dialog.getByLabel('Naziv proizvoda')).toHaveValue(name);
  await dialog.getByLabel('Brend').fill('Primjer Plus');
  await dialog.getByRole('button',{name:'Spremi proizvod'}).click();
  await expect(dialog).toBeHidden();
  await expect(card).toContainText('Primjer Plus');
  await catalog.click();
  await expect(card).toHaveCount(0);
  await supplements.click();
  await expect(card).toContainText('Primjer Plus');
  await expect(card.locator('.balance')).toHaveText('12 kaps.');
  await expect(refill).toBeVisible();
  await post(request,'supplements/bottles/'+product.bottle.id+'/stock',{mode:'add',quantity:'1'});
  await page.getByRole('button',{name:'Osvježi podatke'}).click();
  await expect(card.locator('.balance')).toHaveText('13 kaps.');
  await page.goBack();
  await expect(catalog).toHaveAttribute('aria-current','page');
  await page.goForward();
  await expect(refill).toBeVisible();
  await page.reload();
  await expect(refill).toBeVisible();
  await expect(supplements).toHaveAttribute('aria-current','page');
});

test('failed refill can be closed and retried without losing the list',async({page})=>{
  await mockDashboardApi(page);
  const item={id:'retry',stock:'3',declaration:{name:'Magnezij',unit:'tablet',basis:'unit',servingSize:'1',
    ingredients:[{name:'Magnezij',amount:'20',unit:'mg'}]}};
  await page.route('**/api/nutrition/supplements/catalogue',route=>route.fulfill({json:{ok:true,data:[item]}}));
  await page.route('**/api/nutrition/supplements/bottles/retry/stock',route=>route.fulfill({status:409,json:{detail:'Provjeri stanje.'}}));
  await page.goto('/#nutrition-catalog-supplements');
  const refill=page.getByRole('button',{name:/Radnje dodatka/});
  await refill.click();
  await page.getByRole('dialog',{name:'Radnje dodatka'}).getByRole('button',{name:'Dopuni',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Dodaj na zalihu'});
  await dialog.getByRole('textbox').fill('4');
  await dialog.getByRole('button',{name:'Spremi stanje'}).click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  await dialog.press('Escape');
  await expect(refill).toBeFocused();
  await expect(page.locator('.bottles .balance')).toHaveText('3 tabl.');
  await refill.click();
  await page.getByRole('dialog',{name:'Radnje dodatka'}).getByRole('button',{name:'Dopuni',exact:true}).click();
  await expect(dialog.getByRole('alert')).toHaveCount(0);
});

test('equal inventory receipts identify the affected food, unit and location before reversal',async({page,request})=>{
  await mockDashboardApi(page);
  const suffix=crypto.randomUUID().slice(-8);
  const foods:{id:string;name:string}[]=[];
  for(const name of ['Kruška','Jabuka']){
    const food=await post(request,'foods',{name:name+' '+suffix,source:'Testna deklaracija',nutrients:{kcal:55}});
    await post(request,'inventory/receipts',{foodId:food.id,quantity:'247.625',location:'pantry'});
    foods.push(food);
  }
  await page.goto('/#nutrition-inventory-history');
  const changes=page.locator('.stock-change');
  await expect(page.locator('.nutrition')).toHaveAttribute('aria-busy','false');
  for(const food of foods){
    const row=changes.filter({hasText:food.name});
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('247,625 g');
    await expect(row).toContainText('Smočnica');
  }
  await changes.filter({hasText:foods[0].name}).getByRole('button',{name:'Poništi operaciju'}).click();
  await expect(changes.filter({hasText:foods[0].name}).getByText('Poništeno',{exact:true})).toBeVisible();
  const stock=(await (await request.get('/api/nutrition/inventory')).json()).data;
  expect(stock.filter((l:{food_id:string})=>foods.some(f=>f.id===l.food_id))).toMatchObject([{food_id:foods[1].id,quantity:'247.625'}]);
});

isolatedTest('the last listed transfer shows both locations before reversing both sides',async({page,request})=>{
  await mockDashboardApi(page);
  const suffix=crypto.randomUUID().slice(-8);
  const food=await post(request,'foods',{name:'Krupica '+suffix,source:'Testna deklaracija',nutrients:{kcal:300}});
  const receipt=await post(request,'inventory/receipts',{foodId:food.id,quantity:'100',location:'pantry'});
  const balances=async()=>((await (await request.get('/api/nutrition/inventory')).json()).data)
    .filter((l:{food_id:string})=>l.food_id===food.id);
  const [lot]=await balances();
  const transfer=await post(request,'inventory/transfers',{lotId:receipt.lotId,quantity:'17.247',expectedVersion:lot.version,location:'fridge',reason:'Premještanje'});
  const filler=await post(request,'foods',{name:'Druga namirnica '+suffix,source:'Testna deklaracija',nutrients:{kcal:100}});
  for(let i=0;i<99;i++)await post(request,'inventory/receipts',{foodId:filler.id,quantity:'1',location:'pantry'});
  const limited=(await (await request.get('/api/nutrition/inventory/history?limit=100')).json()).data;
  expect(limited).toHaveLength(100);
  expect(limited.filter((row:{operation_id:string})=>row.operation_id===transfer.operationId)).toHaveLength(1);
  await page.goto('/#nutrition-inventory-history');
  const row=page.locator('.stock-change').filter({hasText:'17,247'});
  await expect(row).toHaveCount(1);
  const text=await row.innerText();
  await row.getByRole('button',{name:'Poništi operaciju'}).click();
  await expect.poll(balances).toMatchObject([{location:'pantry',quantity:'100'}]);
  expect(text).toContain('Smočnica');
  expect(text).toContain('Hladnjak');
  expect(text.match(/17,247 g/g)).toHaveLength(2);
});

test('a transfer has one undo action in history and cannot itself be undone twice',async({page,request})=>{
  await mockDashboardApi(page);
  const name='QA premještanje';
  const food=await post(request,'foods',{name,source:'Testna deklaracija',nutrients:{kcal:'333'}});
  await post(request,'inventory/receipts',{foodId:food.id,quantity:'100',location:'pantry'});
  await page.goto('/#nutrition-inventory');
  const row=page.locator('.catalog-row').filter({hasText:name});
  await row.locator('.identity').click();
  const cards=row.locator('.food-lots > li');
  await cards.getByRole('button',{name:'Detalji i radnje'}).click();
  const dialog=page.getByRole('dialog',{name:'Detalji zalihe'});
  await dialog.locator('[name=kind]').selectOption('transfers');
  await dialog.locator('[name=quantity]').fill('73,625');
  await dialog.locator('[name=location]').selectOption('fridge');
  await dialog.locator('[name=reason]').fill('Novo mjesto');
  await dialog.getByRole('button',{name:'Potvrdi promjenu'}).click();
  await expect(cards).toHaveCount(2);
  await expect(cards.filter({hasText:'Hladnjak'})).toContainText('73,625 g');
  await expect(cards.filter({hasText:'Smočnica'})).toContainText('26,375 g');
  await page.locator('.nutrition-subnav [href="#nutrition-inventory-history"]').click();
  const rows=page.locator('.stock-change').filter({hasText:'73,625'});
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText('Premještanje');
  await rows.getByRole('button',{name:'Poništi operaciju'}).click();
  await expect(rows).toHaveCount(2);
  await expect(rows.getByRole('button')).toHaveCount(0);
  await expect(rows.getByText('Poništeno',{exact:true})).toBeVisible();
  expect(await page.locator('#app-content').evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(2);
  await page.locator('.nutrition-subnav [href="#nutrition-catalog"]').click();
  await row.locator('.identity').click();
  await expect(cards).toHaveCount(1);
  await expect(cards).toContainText('100 g');
  await expect(cards).toContainText('Smočnica');
});

test('catalog retains search, separate prepared portions and unknown stock during a retry',async({page},info)=>{
  await mockDashboardApi(page);
  const foods=['Maslac','Mlijeko','Bademi'].map((name,i)=>({
    id:'f'+i,name,unit:'g',minimumQuantity:'100',nutrients:{kcal:'172'},
  }));
  const lots=[
    {id:'a',food_id:'f0',name:'Maslac',quantity:'230.833',availableQuantity:'230.833',unit:'g',location:'fridge',receivedOn:'2026-10-12'},
    {id:'b',food_id:'f1',name:'Mlijeko',quantity:'80',unit:'g',location:'pantry'},
    {id:'c',batch_id:'batch',name:'Zobena kaša',quantity:'2',availableQuantity:'2',unit:'portion',location:'fridge'},
  ];
  let unavailable=true;
  await page.route('**/api/nutrition/foods',route=>route.fulfill({json:{ok:true,data:foods}}));
  await page.route('**/api/nutrition/inventory',route=>unavailable
    ?route.fulfill({status:503,json:{detail:'Privremeno nedostupno'}})
    :route.fulfill({json:{ok:true,data:lots}}));
  await page.goto('/#nutrition-catalog');
  const search=page.getByRole('searchbox',{name:'Pretraži katalog'});
  const rows=page.locator('.catalog-row');
  await expect(page.getByText('Stanje zaliha nije dostupno.',{exact:false})).toBeVisible();
  await expect(rows).toHaveCount(3);
  await expect(rows.locator('.balance,.low')).toHaveCount(0);
  await expect(page.getByText('Bez zalihe')).toHaveCount(0);
  await search.fill('maslac');
  unavailable=false;
  await page.getByRole('button',{name:'Pokušaj ponovno'}).click();
  await expect(rows.locator('.balance')).toHaveText('Na zalihi 230,833 g');
  await expect(search).toHaveValue('maslac');
  await page.getByRole('button',{name:/Na zalihi 2/}).click();
  await expect(rows).toHaveCount(1);
  await search.clear();
  await expect(rows).toHaveCount(2);
  await expect(rows.filter({hasText:'Mlijeko'})).toContainText('Raspoloživo —');
  await expect(rows.locator('.low')).toHaveCount(0);
  await page.getByRole('button',{name:/Ispod minimuma 1/}).click();
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText('Bademi');
  await page.getByRole('button',{name:/Sve 3/}).click();
  await rows.first().locator('.identity').click();
  if(info.project.name==='chromium')await page.screenshot({path:info.outputPath('combined-390.png'),fullPage:true});
  await page.locator('.catalog .other summary').click();
  const other=page.locator('.catalog .other');
  await expect(other).toContainText('Zobena kaša');
  await other.getByRole('button',{name:'Detalji i radnje'}).click();
  await expect(page.getByRole('dialog')).toContainText('2 porcija');
});

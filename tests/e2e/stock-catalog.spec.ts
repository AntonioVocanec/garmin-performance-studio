import {expect, test, type APIRequestContext} from '@playwright/test';
import {mockDashboardApi} from './fixtures';

test.use({serviceWorkers:'block',viewport:{width:390,height:844}});

async function post(request:APIRequestContext,path:string,data:object){
  const res=await request.post('/api/nutrition/'+path,{data,headers:{'Idempotency-Key':crypto.randomUUID()}});
  expect(res.ok()).toBe(true);
  return (await res.json()).data;
}

test('supplement catalog supports search, tracking and refill while stock only reads declarations',async({page,request},info)=>{
  await mockDashboardApi(page);
  const name='Čisti cink QA';
  const product=await post(request,'supplements/catalogue',{
    declaration:{name,brand:'Primjer',unit:'capsule',servingSize:2,basis:'serving',
      ingredients:[{name:'Cink',amount:'20',unit:'mg'},{name:'Bakar',amount:'2',unit:'mg'}]},
    tracking:false,quantity:0,
  });
  const inventory=page.locator('.nutrition-subnav [href="#nutrition-inventory"]');
  const catalog=page.locator('.nutrition-subnav [href="#nutrition-catalog"]');
  const card=page.locator('.bottles > li').filter({hasText:name});
  await page.goto('/#nutrition-inventory');
  await card.locator('summary').click();
  await expect(card).toContainText('Zaliha se ne prati');
  await expect(card).toContainText('10 mg po jedinici');
  await expect(card.getByRole('button')).toHaveCount(0);
  await expect(page.getByRole('button',{name:/Zaprimi namirnicu|Unesi ručno|Dodaj fotografije deklaracije/})).toHaveCount(0);
  await catalog.click();
  await page.locator('[href="#nutrition-catalog-supplements"]').click();
  await expect(catalog).toHaveAttribute('aria-current','page');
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
  await card.getByRole('button',{name:/Prati zalihu/}).click();
  await save('Prati zalihu','5');
  await expect(card.locator('.balance')).toHaveText('5 kaps.');
  const refill=card.getByRole('button',{name:/Dopuni zalihu/});
  await refill.click();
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
  await card.locator('summary').click();
  await card.getByRole('button',{name:'Ažuriraj deklaraciju'}).click();
  const dialog=page.getByRole('dialog',{name:'Ažuriraj deklaraciju'});
  await expect(dialog.getByLabel('Naziv proizvoda')).toHaveValue(name);
  await dialog.getByLabel('Brend').fill('Primjer Plus');
  await dialog.getByRole('button',{name:'Spremi proizvod'}).click();
  await expect(dialog).toBeHidden();
  await expect(card).toContainText('Primjer Plus');
  await inventory.click();
  await expect(card).toContainText('Primjer Plus');
  await expect(card.locator('.balance')).toHaveText('12 kaps.');
  await expect(refill).toHaveCount(0);
  await post(request,'supplements/bottles/'+product.bottle.id+'/stock',{mode:'add',quantity:'1'});
  await page.getByRole('button',{name:'Osvježi podatke'}).click();
  await expect(card.locator('.balance')).toHaveText('13 kaps.');
  await page.goBack();
  await expect(refill).toBeVisible();
  await page.reload();
  await expect(refill).toBeVisible();
  await expect(catalog).toHaveAttribute('aria-current','page');
});

test('failed refill can be closed and retried without losing the list',async({page})=>{
  await mockDashboardApi(page);
  const item={id:'retry',stock:'3',declaration:{name:'Magnezij',unit:'tablet',basis:'unit',servingSize:'1',
    ingredients:[{name:'Magnezij',amount:'20',unit:'mg'}]}};
  await page.route('**/api/nutrition/supplements/catalogue',route=>route.fulfill({json:{ok:true,data:[item]}}));
  await page.route('**/api/nutrition/supplements/bottles/retry/stock',route=>route.fulfill({status:409,json:{detail:'Provjeri stanje.'}}));
  await page.goto('/#nutrition-catalog-supplements');
  const refill=page.getByRole('button',{name:/Dopuni zalihu/});
  await refill.click();
  const dialog=page.getByRole('dialog',{name:'Dodaj na zalihu'});
  await dialog.getByRole('textbox').fill('4');
  await dialog.getByRole('button',{name:'Spremi stanje'}).click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  await dialog.press('Escape');
  await expect(refill).toBeFocused();
  await expect(page.locator('.bottles .balance')).toHaveText('3 tabl.');
  await refill.click();
  await expect(dialog.getByRole('alert')).toHaveCount(0);
});

test('a transfer has one undo action in history and cannot itself be undone twice',async({page,request})=>{
  await mockDashboardApi(page);
  const name='QA premještanje';
  const food=await post(request,'foods',{name,source:'Testna deklaracija',nutrients:{kcal:'333'}});
  await post(request,'inventory/receipts',{foodId:food.id,quantity:'100',location:'pantry'});
  await page.goto('/#nutrition-inventory');
  const cards=page.locator('.food-lots > li').filter({hasText:name});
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
  await page.locator('.nutrition-subnav [href="#nutrition-inventory"]').click();
  await expect(cards).toHaveCount(1);
  await expect(cards).toContainText('100 g');
  await expect(cards).toContainText('Smočnica');
});
